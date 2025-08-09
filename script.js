/*
 * Bonq: A simple mobile-friendly paddle game.
 *
 * The player controls a paddle at the bottom of the screen to keep the ball
 * bouncing within the play area. Each successful bounce adds to the score and
 * increases the ball's speed slightly. When the ball falls below the paddle,
 * the game ends and the final score is displayed. The game is controlled via
 * touch or mouse movement, and adapts to screen size changes.
 */

// Strict mode for better error checking
'use strict';

// DOM elements
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreBoardDiv = document.getElementById('scoreBoard');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlayMessage = document.getElementById('overlayMessage');
const startButton = document.getElementById('startButton');
const gameContainer = document.getElementById('gameContainer');
const scoreBoard = document.getElementById('scoreBoard');

// Paddle properties
// Keep a base width so power‑ups can temporarily change paddle size and then reset
const paddle = {
    baseWidth: 100,
    width: 100,
    height: 15,
    x: 0,
    y: 0,
    color: '#e0e1dd'
};

// Ball properties
const ball = {
    radius: 10,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    // Use a golden hue reminiscent of a coin
    color: '#f5c518'
};

// Coin/brick properties
const bricks = [];
// baseRowCount defines how many rows of coins appear on level 1. Each subsequent level adds one row.
const baseRowCount = 3;
const brick = {
    rowCount: baseRowCount,
    colCount: 6,
    width: 40,
    height: 40,
    padding: 10,
    offsetTop: 50,
    offsetLeft: 30
};

// Image asset for coin bricks
const coinImg = new Image();
coinImg.src = 'coin.png';

// Audio context for hit sound (lazy initialized)
let audioCtx = null;

function playHitSound() {
    // Create audio context on demand
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(600, audioCtx.currentTime);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    // Short beep
    gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.2);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.2);
}

/* Randomly spawn a power‑up at the specified location.
   There is a small chance for each coin hit to release a power‑up.
   Two types exist: 'life' (adds one life) and 'paddle' (temporarily enlarges the paddle). */
function maybeSpawnPowerUp(x, y) {
    // 20% chance to spawn a power‑up
    const chance = 0.2;
    if (Math.random() < chance) {
        const type = Math.random() < 0.5 ? 'life' : 'paddle';
        powerUps.push({
            x: x,
            y: y,
            radius: 12,
            type: type,
            dy: Math.max(1.5, canvas.height * 0.004)
        });
    }
}

// Game state
let score = 0;
let isRunning = false;
let animationFrameId = null;
let startTime = 0;
// Lives and levels
let lives = 3;
let level = 1;
const maxLevels = 3;

// Power‑ups array. Each power‑up has x, y, radius, type and dy for falling speed
const powerUps = [];
// Timestamp when a paddle size power‑up expires. Null if inactive.
let paddlePowerUpEndTime = null;

/* Update the scoreboard display with current game info. */
function updateScoreboard() {
    const elapsedSec = isRunning ? ((Date.now() - startTime) / 1000).toFixed(2) : '0.00';
    scoreBoardDiv.textContent = `Score: ${score} | Time: ${elapsedSec}s | Lives: ${lives} | Level: ${level}`;
}

/* Resize canvas to fit available space.
 * The canvas fills the width of the container and the remaining height
 * after accounting for the scoreboard. This function should be called
 * whenever the window size changes.
 */
function resizeCanvas() {
    /*
     * Resize the canvas based on the visible viewport rather than the full screen.
     * On many mobile browsers the address bar can hide part of the viewport when
     * scrolled, so using visualViewport.height ensures the paddle always remains
     * visible. The canvas element's CSS height is explicitly set to match the
     * available space and then the backing store dimensions are synchronised
     * with its computed size. This prevents huge canvases on high‑DPR devices
     * and speeds up rendering on mobile.
     */
    // Determine the current viewport height (fallback to innerHeight for browsers
    // that do not support visualViewport)
    const viewportHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    // Match the game container to the visible viewport height. Many mobile
    // browsers report 100vh as the full screen including hidden browser UI,
    // which causes content to extend off screen. Explicitly sizing the
    // container ensures the canvas stays within the visible area.
    gameContainer.style.height = `${viewportHeight}px`;
    // Measure the scoreboard to subtract its height from the available space
    const scoreRect = scoreBoard.getBoundingClientRect();
    // Compute available height for the game area
    const availableHeight = viewportHeight - scoreRect.height;
    // Set the canvas CSS size. Width is 100% of its container; height is the
    // computed available space. Changing the style forces clientWidth/Height
    // calculations to reflect the new dimensions.
    canvas.style.width = '100%';
    canvas.style.height = `${availableHeight}px`;
    // Ensure the flex sizing does not override our explicit height on the canvas
    canvas.style.flex = '0 0 auto';
    // Now synchronise the actual canvas resolution with the CSS size to avoid
    // implicit scaling. Using clientWidth/Height ensures DPR is handled
    // automatically by the browser.
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    canvas.width = cssWidth;
    canvas.height = cssHeight;
    // Reposition the paddle at bottom of the new canvas and adjust its size
    paddle.y = canvas.height - paddle.height - 5;
    // Ensure paddle remains within bounds after resize
    paddle.x = Math.max(0, Math.min(paddle.x, canvas.width - paddle.width));
    // Keep the ball within bounds after resizing
    ball.x = Math.max(ball.radius, Math.min(ball.x, canvas.width - ball.radius));
    ball.y = Math.max(ball.radius, Math.min(ball.y, canvas.height - ball.radius));
    // Recalculate brick positions and sizes if bricks exist. This preserves
    // visibility states while adapting coin size to the new canvas. The
    // calculation mirrors setupBricks() but does not reset visibility.
    if (bricks.length > 0) {
        const rows = brick.rowCount;
        const cols = brick.colCount;
        const padding = brick.padding;
        // Recompute coin size fresh each time: width based on full canvas width and
        // height limited to 20% of canvas height. This avoids cumulative
        // shrinkage by ignoring the previous offsetLeft.
        const totalPaddingX = (cols - 1) * padding;
        const totalPaddingY = (rows - 1) * padding;
        const maxRowsHeight = canvas.height * 0.20;
        const coinSizeFromWidth = (canvas.width - totalPaddingX) / cols;
        const coinSizeFromHeight = (maxRowsHeight - totalPaddingY) / rows;
        let coinSize = Math.min(coinSizeFromWidth, coinSizeFromHeight);
        // Update global brick dimensions
        brick.width = coinSize;
        brick.height = coinSize;
        // Compute centred offsets
        const totalBricksWidth = cols * coinSize + totalPaddingX;
        const totalBricksHeight = rows * coinSize + totalPaddingY;
        const newOffsetLeft = (canvas.width - totalBricksWidth) / 2;
        // Centre vertically within the 20% area; ensure a small margin
        const topBudget = maxRowsHeight;
        const newOffsetTop = Math.max(10, (topBudget - totalBricksHeight) / 2);
        brick.offsetLeft = newOffsetLeft;
        brick.offsetTop = newOffsetTop;
        // Update individual bricks positions and sizes while preserving visibility
        for (let c = 0; c < cols; c++) {
            if (!bricks[c]) bricks[c] = [];
            for (let r = 0; r < rows; r++) {
                if (!bricks[c][r]) {
                    bricks[c][r] = { x: 0, y: 0, width: coinSize, height: coinSize, visible: true };
                }
                const b = bricks[c][r];
                b.width = coinSize;
                b.height = coinSize;
                b.x = newOffsetLeft + c * (coinSize + padding);
                b.y = newOffsetTop + r * (coinSize + padding);
            }
        }
    }
}

/* Initialize game variables and start a new round */
function initGame() {
    score = 0;
    lives = 3;
    level = 1;
    paddle.width = paddle.baseWidth;
    paddlePowerUpEndTime = null;
    updateScoreboard();
    isRunning = true;
    overlay.classList.add('hidden');
    resizeCanvas();
    // Initialize paddle position in the center bottom
    paddle.x = (canvas.width - paddle.width) / 2;
    paddle.y = canvas.height - paddle.height - 5;
    // Initialize ball position near center with random velocity
    function resetBall() {
        ball.x = canvas.width / 2;
        ball.y = canvas.height / 2;
        // Use a faster initial speed to improve the pace on mobile. 0.006 times
        // the minimum canvas dimension gives a snappier start compared to the
        // previous 0.004 factor.
        // Use a faster initial speed (0.008 of the minimum dimension) for snappier gameplay
        // Double the baseline speed to make the game much faster. 0.02 of the
        // smallest canvas dimension yields a noticeably quicker ball.
        const initialSpeed = Math.min(canvas.width, canvas.height) * 0.02;
        const angle = (Math.random() * Math.PI / 3) + Math.PI / 6;
        ball.dx = initialSpeed * Math.cos(angle);
        ball.dy = -initialSpeed * Math.sin(angle);
    }
    resetBall();
    // Initialize bricks (coins)
    brick.rowCount = baseRowCount;
    setupBricks();
    // Clear powerUps array
    powerUps.length = 0;
    // Record start time for timer
    startTime = Date.now();
    // Start game loop
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
    }
    animationFrameId = requestAnimationFrame(gameLoop);
}

/* Set up the bricks grid based on current brick.rowCount and brick.colCount. */
function setupBricks() {
    bricks.length = 0;
    // Compute coin (brick) size so that the rows occupy no more than 20% of the
    // canvas height and the coins are as large as possible. Do not reuse the
    // previous offsetLeft; instead compute fresh values each time to avoid
    // progressively shrinking coins on restart.  Horizontal size is based on
    // the canvas width minus total padding. Vertical size is based on the
    // available height budget (20% of canvas height).
    const rows = brick.rowCount;
    const cols = brick.colCount;
    const padding = brick.padding;
    const totalPaddingX = (cols - 1) * padding;
    const totalPaddingY = (rows - 1) * padding;
    // Potential coin size based on horizontal space (no margin factor so coins
    // are as large as possible). This fills the width minus paddings.
    const coinSizeFromWidth = (canvas.width - totalPaddingX) / cols;
    // Maximum height budget for the rows (20% of canvas height)
    const maxRowsHeight = canvas.height * 0.20;
    // Potential coin size based on vertical space
    const coinSizeFromHeight = (maxRowsHeight - totalPaddingY) / rows;
    // Choose the smaller of the two to fit both dimensions
    const coinSize = Math.min(coinSizeFromWidth, coinSizeFromHeight);
    brick.width = coinSize;
    brick.height = coinSize;
    // Centre bricks horizontally and vertically within the 20% region
    const totalBricksWidth = cols * coinSize + totalPaddingX;
    const totalBricksHeight = rows * coinSize + totalPaddingY;
    brick.offsetLeft = (canvas.width - totalBricksWidth) / 2;
    // Place the rows near the top with a small margin, but vertically centred
    // within the 20% area if space permits
    const verticalBudget = maxRowsHeight;
    const topMargin = Math.max(10, (verticalBudget - totalBricksHeight) / 2);
    brick.offsetTop = topMargin;
    // Build brick grid
    for (let c = 0; c < cols; c++) {
        bricks[c] = [];
        for (let r = 0; r < rows; r++) {
            const x = brick.offsetLeft + c * (coinSize + padding);
            const y = brick.offsetTop + r * (coinSize + padding);
            bricks[c][r] = { x, y, width: coinSize, height: coinSize, visible: true };
        }
    }
}

/* Start a new level. Increase level counter, update brick row count and rebuild bricks.
   Also reposition ball and paddle, optionally increasing ball speed a bit. */
function initLevel() {
    // increase level number
    level++;
    // Increase row count (baseRowCount + level -1)
    brick.rowCount = baseRowCount + (level - 1);
    // Setup bricks
    setupBricks();
    // Reset ball position and randomize velocity
    // Increase the baseline speed for each level. The factor 0.006 makes
    // the game more dynamic and the multiplier scales with level.
    const initialSpeed = Math.min(canvas.width, canvas.height) * 0.02 * (1 + (level - 1) * 0.2);
    const angle = (Math.random() * Math.PI / 3) + Math.PI / 6;
    ball.x = canvas.width / 2;
    ball.y = canvas.height / 2;
    ball.dx = initialSpeed * Math.cos(angle);
    ball.dy = -initialSpeed * Math.sin(angle);
    // Reset paddle position and width (reset enlarge)
    paddle.width = paddle.baseWidth;
    paddle.x = (canvas.width - paddle.width) / 2;
    paddlePowerUpEndTime = null;
    // Clear any existing power‑ups
    powerUps.length = 0;
    updateScoreboard();
}

/* Draw the paddle and ball */
function draw() {
    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Draw paddle
    ctx.fillStyle = paddle.color;
    ctx.fillRect(paddle.x, paddle.y, paddle.width, paddle.height);
    // Draw ball
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fillStyle = ball.color;
    ctx.fill();
    ctx.closePath();

    // Draw bricks (coins)
    for (let c = 0; c < brick.colCount; c++) {
        for (let r = 0; r < brick.rowCount; r++) {
            const b = bricks[c][r];
            if (b.visible) {
                // Draw the coin image
                ctx.drawImage(coinImg, b.x, b.y, b.width, b.height);
            }
        }
    }
    // Draw power‑ups as colored circles
    powerUps.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        // Color based on type
        if (p.type === 'life') {
            ctx.fillStyle = '#76c893'; // greenish for extra life
        } else if (p.type === 'paddle') {
            ctx.fillStyle = '#5e8ff2'; // blue for paddle enlarge
        } else {
            ctx.fillStyle = '#ffffff';
        }
        ctx.fill();
        ctx.closePath();
    });
}

/* Update positions and check collisions */
function update() {
    // Update paddle size power‑up expiration
    if (paddlePowerUpEndTime && Date.now() > paddlePowerUpEndTime) {
        paddle.width = paddle.baseWidth;
        paddlePowerUpEndTime = null;
        // Constrain paddle within bounds after resizing
        if (paddle.x + paddle.width > canvas.width) {
            paddle.x = canvas.width - paddle.width;
        }
    }
    // Update ball position
    ball.x += ball.dx;
    ball.y += ball.dy;
    // Bounce off left and right walls
    if (ball.x - ball.radius <= 0) {
        ball.x = ball.radius;
        ball.dx = Math.abs(ball.dx);
    } else if (ball.x + ball.radius >= canvas.width) {
        ball.x = canvas.width - ball.radius;
        ball.dx = -Math.abs(ball.dx);
    }
    // Bounce off top
    if (ball.y - ball.radius <= 0) {
        ball.y = ball.radius;
        ball.dy = Math.abs(ball.dy);
    }

    // Check collision with bricks (coins). Use circle‑circle detection for more realism.
    outer: for (let c = 0; c < brick.colCount; c++) {
        for (let r = 0; r < brick.rowCount; r++) {
            const b = bricks[c][r];
            if (b.visible) {
                const cx = b.x + b.width / 2;
                const cy = b.y + b.height / 2;
                const radiusSum = ball.radius + b.width / 2;
                const dx = ball.x - cx;
                const dy = ball.y - cy;
                if (dx * dx + dy * dy <= radiusSum * radiusSum) {
                    // Collision detected: hide brick, bounce ball, increment score
                    b.visible = false;
                    score += 10;
                    // Bounce: reverse vertical direction
                    ball.dy = -ball.dy;
                    playHitSound();
                    updateScoreboard();
                    // Possibly spawn a power‑up at this brick's center
                    maybeSpawnPowerUp(cx, cy);
                    break outer;
                }
            }
        }
    }
    // Check if all bricks are cleared
    let allCleared = true;
    for (let c = 0; c < brick.colCount; c++) {
        for (let r = 0; r < brick.rowCount; r++) {
            if (bricks[c][r].visible) {
                allCleared = false;
                break;
            }
        }
        if (!allCleared) break;
    }
    if (allCleared) {
        // If not the last level, start next level. Otherwise, player wins.
        if (level < maxLevels) {
            initLevel();
        } else {
            gameOver(true);
        }
        return;
    }
    // Paddle collision (only if moving down)
    if (ball.dy > 0 && ball.y + ball.radius >= paddle.y) {
        if (ball.x >= paddle.x && ball.x <= paddle.x + paddle.width) {
            // Reflect ball vertically
            ball.y = paddle.y - ball.radius;
            ball.dy = -Math.abs(ball.dy);
            // Adjust x velocity based on where it hit the paddle
            const hitPoint = (ball.x - (paddle.x + paddle.width / 2)) / (paddle.width / 2);
            ball.dx += hitPoint * 0.5 * Math.abs(ball.dy);
            // Normalize speed to avoid infinite acceleration
            const speed = Math.sqrt(ball.dx * ball.dx + ball.dy * ball.dy);
            // Allow a higher maximum speed to keep the game pace lively on small screens.
            const maxSpeed = Math.min(Math.max(canvas.width, canvas.height) * 0.06, 50);
            const newSpeed = Math.min(speed * 1.05, maxSpeed);
            const angle = Math.atan2(ball.dy, ball.dx);
            ball.dx = newSpeed * Math.cos(angle);
            ball.dy = newSpeed * Math.sin(angle);
            // Increment score slightly for paddle hits
            score += 1;
            updateScoreboard();
        }
    }
    // Update power‑ups positions and handle collisions with paddle
    for (let i = powerUps.length - 1; i >= 0; i--) {
        const p = powerUps[i];
        p.y += p.dy;
        // Check if collected by paddle
        if (p.y + p.radius >= paddle.y && p.x >= paddle.x && p.x <= paddle.x + paddle.width) {
            // Apply effect
            if (p.type === 'life') {
                lives += 1;
            } else if (p.type === 'paddle') {
                paddle.width = paddle.baseWidth * 1.5;
                // Ensure paddle stays within bounds
                if (paddle.x + paddle.width > canvas.width) {
                    paddle.x = canvas.width - paddle.width;
                }
                paddlePowerUpEndTime = Date.now() + 10000; // 10 seconds
            }
            // Remove power‑up
            powerUps.splice(i, 1);
            updateScoreboard();
            continue;
        }
        // Remove if off screen
        if (p.y - p.radius > canvas.height) {
            powerUps.splice(i, 1);
        }
    }
    // Check for ball dropping below the canvas
    if (ball.y - ball.radius > canvas.height) {
        lives -= 1;
        updateScoreboard();
        if (lives > 0) {
            // Reset ball and paddle positions, keep bricks and score
            // Reset paddle width if enlarged
            paddle.width = paddle.baseWidth;
            paddlePowerUpEndTime = null;
            paddle.x = (canvas.width - paddle.width) / 2;
            paddle.y = canvas.height - paddle.height - 5;
            // Reset ball
            // Use the higher base speed (0.006) when resetting after losing a life
            const initialSpeed = Math.min(canvas.width, canvas.height) * 0.02 * (1 + (level - 1) * 0.2);
            const angle = (Math.random() * Math.PI / 3) + Math.PI / 6;
            ball.x = canvas.width / 2;
            ball.y = canvas.height / 2;
            ball.dx = initialSpeed * Math.cos(angle);
            ball.dy = -initialSpeed * Math.sin(angle);
            // Clear existing power‑ups
            powerUps.length = 0;
        } else {
            gameOver();
            return;
        }
    }
    // Update scoreboard timer each frame
    updateScoreboard();
}

/* Main game loop */
function gameLoop() {
    if (!isRunning) return;
    update();
    draw();
    animationFrameId = requestAnimationFrame(gameLoop);
}

/* Display game over overlay */
function gameOver(won = false) {
    isRunning = false;
    cancelAnimationFrame(animationFrameId);
    // Compute elapsed time if started
    const elapsedMs = Date.now() - startTime;
    const seconds = (elapsedMs / 1000).toFixed(2);
    // Set overlay content
    if (won) {
        // Player completed all levels
        overlayTitle.textContent = 'You Win!';
        overlayMessage.innerHTML = `Final Time: ${seconds} seconds<br/>Final Score: ${score}`;
    } else {
        overlayTitle.textContent = 'Game Over';
        overlayMessage.innerHTML = `Final Score: ${score}<br/>Time: ${seconds} seconds`;
    }
    startButton.textContent = 'Play Again';
    overlay.classList.remove('hidden');
}

/* Handle pointer/touch movement to control the paddle */
function handlePointerMove(event) {
    // Prevent default browser behaviour (like scrolling) on touch devices
    if (event.touches) {
        event.preventDefault();
    }
    // Determine pointer X position relative to the canvas. For touch events,
    // use the first touch point. For pointer/mouse events, use clientX.
    const rect = canvas.getBoundingClientRect();
    let pointerX;
    if (event.touches && event.touches.length > 0) {
        pointerX = event.touches[0].clientX - rect.left;
    } else if (typeof event.clientX === 'number') {
        pointerX = event.clientX - rect.left;
    } else {
        // If no valid coordinate is available, do nothing
        return;
    }
    // Center the paddle on the pointer
    paddle.x = pointerX - paddle.width / 2;
    // Constrain within boundaries
    if (paddle.x < 0) paddle.x = 0;
    if (paddle.x + paddle.width > canvas.width) paddle.x = canvas.width - paddle.width;
}

/* Bind event listeners */
function bindEvents() {
    // Start button click
    startButton.addEventListener('click', () => {
        initGame();
    });
    // Pointer move event for modern browsers. We also attach to document to
    // ensure the paddle responds even if the pointer leaves the canvas.
    // Use pointermove with passive: false so we can prevent default scrolling on some devices
    canvas.addEventListener('pointermove', handlePointerMove, { passive: false });
    document.addEventListener('pointermove', handlePointerMove, { passive: false });
    // Mouse move for browsers that do not fully support pointer events
    canvas.addEventListener('mousemove', handlePointerMove, { passive: false });
    document.addEventListener('mousemove', handlePointerMove, { passive: false });
    // Touch move to support mobile devices
    // Touch events for mobile: handle both move and start so dragging the finger moves the paddle.
    // Only listen for touchstart on the canvas. Listening on the document
    // interferes with UI elements like the Start button, preventing it from
    // receiving its click/touch events.
    canvas.addEventListener('touchstart', handlePointerMove, { passive: false });
    canvas.addEventListener('touchmove', handlePointerMove, { passive: false });
    document.addEventListener('touchmove', handlePointerMove, { passive: false });
    // Prevent default touch actions to avoid scrolling while interacting with the game
    canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
    }, { passive: false });
    // Resize on window change
    window.addEventListener('resize', resizeCanvas);
    // Also listen to visual viewport changes (mobile address bar hide/show). This
    // ensures the game resizes when the browser UI changes height on mobile.
    if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', resizeCanvas);
    }

    // Keyboard controls (left/right arrows) for desktop users
    window.addEventListener('keydown', (e) => {
        if (!isRunning) return;
        const step = Math.max(10, canvas.width * 0.02);
        if (e.key === 'ArrowLeft') {
            paddle.x -= step;
        } else if (e.key === 'ArrowRight') {
            paddle.x += step;
        }
        // Constrain within boundaries
        if (paddle.x < 0) paddle.x = 0;
        if (paddle.x + paddle.width > canvas.width) paddle.x = canvas.width - paddle.width;
    });
}

// On load
window.addEventListener('load', () => {
    bindEvents();
    resizeCanvas();
    // Show initial overlay
    overlayTitle.textContent = 'Bonq';
    // Show instructions themed around BonqCoin and new features
    overlayMessage.textContent = 'Use the paddle to bonk the coin and clear all coins. Catch falling power‑ups to gain extra lives or enlarge your paddle. Clear all levels to win!';
    startButton.textContent = 'Start Game';
    overlay.classList.remove('hidden');
});