const { ipcRenderer } = require('electron');

// DOM Elements
const btnMinimize = document.getElementById('btnMinimize');
const btnClose = document.getElementById('btnClose');
const lblCpuTemp = document.getElementById('lblCpuTemp');
const lblFanRpm = document.getElementById('lblFanRpm');
const tempRingBar = document.getElementById('tempRingBar');
const rpmRingBar = document.getElementById('rpmRingBar');
const lblTempStatus = document.getElementById('lblTempStatus');
const lblRpmStatus = document.getElementById('lblRpmStatus');

const btnModeAuto = document.getElementById('btnModeAuto');
const btnModeManual = document.getElementById('btnModeManual');
const btnModeCurve = document.getElementById('btnModeCurve');
const btnModeFull = document.getElementById('btnModeFull');
const sliderWrapper = document.getElementById('sliderWrapper');
const curveEditorWrapper = document.getElementById('curveEditorWrapper');
const rngFanLevel = document.getElementById('rngFanLevel');
const lblSelectedLevel = document.getElementById('lblSelectedLevel');
const chkAutostart = document.getElementById('chkAutostart');

const thermalCanvas = document.getElementById('thermalChart');
const thermalCtx = thermalCanvas.getContext('2d');
const curveCanvas = document.getElementById('curveCanvas');
const curveCtx = curveCanvas.getContext('2d');

const lblStatusText = document.getElementById('lblStatusText');
const statusDot = document.getElementById('statusDot');
const lblSysInfo = document.getElementById('lblSysInfo');

// Progress Rings
const RING_CIRCUMFERENCE = 408.4; // 2 * PI * 65

// Initialize rings
[tempRingBar, rpmRingBar].forEach(bar => {
    bar.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
    bar.style.strokeDashoffset = RING_CIRCUMFERENCE;
});

// App Window Action Events
btnMinimize.addEventListener('click', () => ipcRenderer.send('window-minimize'));
btnClose.addEventListener('click', () => ipcRenderer.send('window-close'));

// Track history data
const maxDataPoints = 40;
const cpuTempHistory = Array(maxDataPoints).fill(0);
const fanRpmHistory = Array(maxDataPoints).fill(0);

function updateGauge(bar, value, max, color) {
    const percentage = Math.min(Math.max(value / max, 0), 1);
    const offset = RING_CIRCUMFERENCE - (percentage * RING_CIRCUMFERENCE);
    bar.style.strokeDashoffset = offset;
    bar.style.stroke = color;
}

// -------------------------------------------------------------
// Interactive Custom Fan Curve Graph Editor
// -------------------------------------------------------------
const curveTemps = [30, 45, 60, 75, 90]; // Fixed temperature nodes
let curveLevels = [1, 2, 3, 5, 7];      // Initial default fan level nodes (0 to 7)
let draggingNodeIndex = -1;

function getCurveNodeCoords(index) {
    const marginX = 40;
    const marginY = 20;
    const x = marginX + index * (curveCanvas.width - 2 * marginX) / (curveTemps.length - 1);
    const y = marginY + (7 - curveLevels[index]) * (curveCanvas.height - 2 * marginY) / 7;
    return { x, y };
}

function drawCurveEditor() {
    curveCtx.clearRect(0, 0, curveCanvas.width, curveCanvas.height);

    // Draw Grid Lines (levels 0-7)
    curveCtx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    curveCtx.lineWidth = 1;
    for (let i = 0; i <= 7; i++) {
        const coords = getCurveNodeCoords(0);
        const y = 20 + i * (curveCanvas.height - 40) / 7;
        curveCtx.beginPath();
        curveCtx.moveTo(0, y);
        curveCtx.lineTo(curveCanvas.width, y);
        curveCtx.stroke();
    }

    // Draw Connective Lines
    curveCtx.strokeStyle = '#9b59b6';
    curveCtx.lineWidth = 3;
    curveCtx.shadowColor = 'rgba(155, 89, 182, 0.5)';
    curveCtx.shadowBlur = 8;
    curveCtx.beginPath();
    for (let i = 0; i < curveTemps.length; i++) {
        const { x, y } = getCurveNodeCoords(i);
        if (i === 0) curveCtx.moveTo(x, y);
        else curveCtx.lineTo(x, y);
    }
    curveCtx.stroke();
    curveCtx.shadowBlur = 0; // Reset shadow

    // Draw Nodes & Labels
    for (let i = 0; i < curveTemps.length; i++) {
        const { x, y } = getCurveNodeCoords(i);

        // Outer glow circle
        curveCtx.fillStyle = draggingNodeIndex === i ? 'rgba(155, 89, 182, 0.5)' : 'rgba(255, 255, 255, 0.1)';
        curveCtx.beginPath();
        curveCtx.arc(x, y, 10, 0, Math.PI * 2);
        curveCtx.fill();

        // Inner solid circle
        curveCtx.fillStyle = '#9b59b6';
        curveCtx.beginPath();
        curveCtx.arc(x, y, 5, 0, Math.PI * 2);
        curveCtx.fill();

        // Node Text Labels
        curveCtx.fillStyle = '#8b949e';
        curveCtx.font = '8px Inter';
        curveCtx.textAlign = 'center';
        curveCtx.fillText(`${curveTemps[i]}°`, x, curveCanvas.height - 4);
        curveCtx.fillStyle = '#f0f3f6';
        curveCtx.fillText(`L${curveLevels[i]}`, x, y - 13);
    }
}

// Draggable Event Listeners
curveCanvas.addEventListener('mousedown', (e) => {
    const rect = curveCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    for (let i = 0; i < curveTemps.length; i++) {
        const { x, y } = getCurveNodeCoords(i);
        const dist = Math.hypot(mx - x, my - y);
        if (dist <= 15) {
            draggingNodeIndex = i;
            break;
        }
    }
});

curveCanvas.addEventListener('mousemove', (e) => {
    if (draggingNodeIndex === -1) return;

    const rect = curveCanvas.getBoundingClientRect();
    const my = e.clientY - rect.top;
    const marginY = 20;

    // Calculate node level based on Y coordinate position
    const relativeY = Math.min(Math.max((my - marginY) / (curveCanvas.height - 2 * marginY), 0), 1);
    const targetLevel = Math.round(7 - relativeY * 7);

    if (curveLevels[draggingNodeIndex] !== targetLevel) {
        curveLevels[draggingNodeIndex] = targetLevel;
        drawCurveEditor();
        evaluateCurveControl();
    }
});

window.addEventListener('mouseup', () => {
    draggingNodeIndex = -1;
});

// Evaluate Curve Level dynamically
let lastComputedLevel = -1;

function evaluateCurveControl(currentTemp) {
    if (currentMode !== 'curve') return;
    
    const temp = currentTemp || parseInt(lblCpuTemp.textContent) || 50;
    let targetLevel = 1;

    if (temp <= curveTemps[0]) {
        targetLevel = curveLevels[0];
    } else if (temp >= curveTemps[curveTemps.length - 1]) {
        targetLevel = curveLevels[curveTemps.length - 1];
    } else {
        // Interpolate between nodes
        for (let i = 0; i < curveTemps.length - 1; i++) {
            if (temp >= curveTemps[i] && temp <= curveTemps[i+1]) {
                const range = curveTemps[i+1] - curveTemps[i];
                const ratio = (temp - curveTemps[i]) / range;
                targetLevel = Math.round(curveLevels[i] + ratio * (curveLevels[i+1] - curveLevels[i]));
                break;
            }
        }
    }

    // Set level if changed
    if (targetLevel !== lastComputedLevel) {
        lastComputedLevel = targetLevel;
        ipcRenderer.send('set-fan-level', targetLevel);
    }
}

// -------------------------------------------------------------
// Control Mode Toggles
// -------------------------------------------------------------
let currentMode = 'auto'; // 'auto', 'manual', 'curve', 'full'

function selectMode(mode) {
    currentMode = mode;
    
    // Reset active button highlights
    btnModeAuto.classList.remove('active');
    btnModeManual.classList.remove('active');
    btnModeCurve.classList.remove('active');
    btnModeFull.classList.remove('active');

    // Reset panel wrappers
    sliderWrapper.classList.add('disabled');
    curveEditorWrapper.classList.add('disabled');

    if (mode === 'auto') {
        btnModeAuto.classList.add('active');
        ipcRenderer.send('set-fan-level', 128); // BIOS Auto
    } else if (mode === 'manual') {
        btnModeManual.classList.add('active');
        sliderWrapper.classList.remove('disabled');
        ipcRenderer.send('set-fan-level', rngFanLevel.value);
    } else if (mode === 'curve') {
        btnModeCurve.classList.add('active');
        curveEditorWrapper.classList.remove('disabled');
        drawCurveEditor();
        lastComputedLevel = -1; // Reset to force trigger
        evaluateCurveControl();
    } else if (mode === 'full') {
        btnModeFull.classList.add('active');
        ipcRenderer.send('set-fan-level', 64); // Disengaged
    }
}

btnModeAuto.addEventListener('click', () => selectMode('auto'));
btnModeManual.addEventListener('click', () => selectMode('manual'));
btnModeCurve.addEventListener('click', () => selectMode('curve'));
btnModeFull.addEventListener('click', () => selectMode('full'));

rngFanLevel.addEventListener('input', (e) => {
    lblSelectedLevel.textContent = e.target.value;
    if (currentMode === 'manual') {
        ipcRenderer.send('set-fan-level', e.target.value);
    }
});

// Autostart boot setting change
chkAutostart.addEventListener('change', (e) => {
    ipcRenderer.send('toggle-autostart', e.target.checked);
});

ipcRenderer.on('autostart-status', (event, enabled) => {
    chkAutostart.checked = enabled;
});

// -------------------------------------------------------------
// History Graph Rendering
// -------------------------------------------------------------
function drawChart() {
    thermalCtx.clearRect(0, 0, thermalCanvas.width, thermalCanvas.height);

    // Draw Grid Lines
    thermalCtx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    thermalCtx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
        const y = (thermalCanvas.height / 4) * i;
        thermalCtx.beginPath();
        thermalCtx.moveTo(0, y);
        thermalCtx.lineTo(thermalCanvas.width, y);
        thermalCtx.stroke();
    }

    const stepX = thermalCanvas.width / (maxDataPoints - 1);

    // Temp Line (Cyan)
    thermalCtx.strokeStyle = '#00adb5';
    thermalCtx.lineWidth = 2;
    thermalCtx.beginPath();
    for (let i = 0; i < maxDataPoints; i++) {
        const val = cpuTempHistory[i];
        const x = i * stepX;
        const y = thermalCanvas.height - (val / 100) * thermalCanvas.height;
        if (i === 0) thermalCtx.moveTo(x, y);
        else thermalCtx.lineTo(x, y);
    }
    thermalCtx.stroke();

    // RPM Line (Red)
    thermalCtx.strokeStyle = '#e62117';
    thermalCtx.lineWidth = 1.5;
    thermalCtx.setLineDash([2, 2]);
    thermalCtx.beginPath();
    for (let i = 0; i < maxDataPoints; i++) {
        const val = fanRpmHistory[i];
        const x = i * stepX;
        const y = thermalCanvas.height - (val / 5000) * thermalCanvas.height;
        if (i === 0) thermalCtx.moveTo(x, y);
        else thermalCtx.lineTo(x, y);
    }
    thermalCtx.stroke();
    thermalCtx.setLineDash([]);
}

// -------------------------------------------------------------
// Real-time Status Receiver
// -------------------------------------------------------------
ipcRenderer.on('status-update', (event, status) => {
    const temp = status.cpuTemp;
    const rpm = status.fanRpm;
    const level = status.fanLevel;

    // Display sensors
    lblCpuTemp.textContent = temp;
    lblCpuTemp.style.color = temp > 75 ? '#e62117' : (temp > 60 ? '#f39c12' : '#f0f3f6');
    lblFanRpm.textContent = rpm;

    updateGauge(tempRingBar, temp, 100, temp > 75 ? '#e62117' : (temp > 60 ? '#f39c12' : '#00adb5'));
    updateGauge(rpmRingBar, rpm, 5000, '#e62117');

    lblTempStatus.textContent = temp > 75 ? 'Thermal Warning: High' : (temp > 60 ? 'Thermal State: Normal' : 'Thermal State: Cool');
    lblRpmStatus.textContent = rpm > 4000 ? 'Fan: Extreme Performance' : (rpm > 1000 ? 'Fan: Operating' : (rpm > 0 ? 'Fan: Low Speed' : 'Fan: Inactive'));

    // If Custom curve is active, recalculate targets dynamically based on new temperature
    if (currentMode === 'curve') {
        evaluateCurveControl(temp);
    }

    // Sync button toggle highlights
    if (level === 128) {
        if (currentMode !== 'auto' && currentMode !== 'curve') {
            selectMode('auto');
        }
    } else if (level === 64) {
        if (currentMode !== 'full') {
            selectMode('full');
        }
    } else {
        // Manual override level (0-7)
        if (currentMode !== 'manual' && currentMode !== 'curve') {
            selectMode('manual');
            rngFanLevel.value = level;
            lblSelectedLevel.textContent = level;
        }
    }

    // Dynamic model identification
    if (status.modelName) {
        lblSysInfo.textContent = status.modelName;
    }

    // Add to history & redraw chart
    cpuTempHistory.shift();
    cpuTempHistory.push(temp);
    
    fanRpmHistory.shift();
    fanRpmHistory.push(rpm);

    drawChart();

    statusDot.className = 'status-indicator online';
    lblStatusText.textContent = `EC Controller: Connected (Level ${level === 128 ? 'Auto' : (level === 64 ? 'Full' : level)})`;
});

ipcRenderer.on('set-fan-level-response', (event, response) => {
    if (response && response.status === 'error') {
        lblStatusText.textContent = `EC Error: ${response.message}`;
        statusDot.className = 'status-indicator offline';
    }
});

// Initial load rendering
drawChart();
drawCurveEditor();
selectMode('auto');
