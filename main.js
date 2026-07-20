const { app, BrowserWindow, ipcMain, dialog, Tray, Menu } = require('electron');
const path = require('path');
const { spawn, exec } = require('child_process');

app.commandLine.appendSwitch('disable-gpu-program-cache');
app.commandLine.appendSwitch('disable-http-cache');

let mainWindow;
let ecProcess;
let tray = null;
let isQuitting = false;

function checkElevation(callback) {
    exec('net session', (err) => {
        callback(!err);
    });
}

function createTray() {
    tray = new Tray(path.join(__dirname, 'tray_icon.jpg'));
    const contextMenu = Menu.buildFromTemplate([
        { 
            label: 'Open Dashboard', 
            click: () => {
                if (mainWindow) {
                    mainWindow.show();
                }
            } 
        },
        { type: 'separator' },
        { 
            label: 'Exit', 
            click: () => {
                isQuitting = true;
                app.quit();
            } 
        }
    ]);
    tray.setToolTip('ThinkPad Fan Control');
    tray.setContextMenu(contextMenu);
    
    // Double click tray icon to restore window
    tray.on('double-click', () => {
        if (mainWindow) {
            mainWindow.show();
        }
    });
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 850,
        height: 650,
        resizable: false,
        frame: false,
        transparent: true,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    mainWindow.loadFile('index.html');

    // Intercept close button to hide in tray
    mainWindow.on('close', (event) => {
        if (!isQuitting) {
            event.preventDefault();
            mainWindow.hide();
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
        if (ecProcess) {
            ecProcess.kill();
        }
    });
}

function startECHelper() {
    ecProcess = spawn(path.join(__dirname, 'ec_helper.exe'), [], {
        cwd: __dirname
    });

    let buffer = '';
    ecProcess.stdout.on('data', (data) => {
        buffer += data.toString();
        let lines = buffer.split('\n');
        buffer = lines.pop();

        for (let line of lines) {
            line = line.trim();
            if (line.startsWith('{') && line.endsWith('}')) {
                try {
                    const status = JSON.parse(line);
                    if (mainWindow) {
                        mainWindow.webContents.send('status-update', status);
                    }
                } catch (e) {
                    // Ignore
                }
            }
        }
    });

    ecProcess.stderr.on('data', (data) => {
        console.error(`EC Helper Error: ${data}`);
    });
}

app.whenReady().then(() => {
    checkElevation((isAdmin) => {
        if (!isAdmin) {
            const appPath = process.argv[0];
            const args = process.argv.slice(1).map(arg => `\\"${arg}\\"`).join(', ');
            const psCommand = `Start-Process -FilePath "${appPath}" -ArgumentList ${args} -Verb RunAs`;
            
            exec(`powershell -Command "${psCommand}"`, (e) => {
                app.quit();
            });
        } else {
            createWindow();
            createTray();
            startECHelper();

            // Send dynamic autostart state to UI on load
            const settings = app.getLoginItemSettings();
            setTimeout(() => {
                if (mainWindow) {
                    mainWindow.webContents.send('autostart-status', settings.openAtLogin);
                }
            }, 3000);
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Set fan level IPC
ipcMain.on('set-fan-level', (event, level) => {
    exec(`"${path.join(__dirname, 'ec_helper.exe')}" --set ${level}`, { cwd: __dirname }, (err, stdout, stderr) => {
        if (err) {
            event.reply('set-fan-level-response', { status: 'error', message: err.message });
        } else {
            try {
                const response = JSON.parse(stdout.trim());
                event.reply('set-fan-level-response', response);
            } catch (e) {
                event.reply('set-fan-level-response', { status: 'success' });
            }
        }
    });
});

// Toggle Autostart IPC
ipcMain.on('toggle-autostart', (event, enable) => {
    try {
        app.setLoginItemSettings({
            openAtLogin: enable,
            path: process.execPath,
            args: ['--minimized']
        });
        event.reply('autostart-status', enable);
    } catch (err) {
        console.error('Failed to set autostart:', err);
    }
});

// Window controls
ipcMain.on('window-minimize', () => {
    if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window-close', () => {
    // Hide window to system tray
    if (mainWindow) mainWindow.hide();
});
