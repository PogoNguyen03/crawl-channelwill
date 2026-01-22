const { app, BrowserWindow } = require('electron');
const path = require('path');
const expressApp = require('./app.js');

let server;

function createWindow() {
    const win = new BrowserWindow({
        width: 1250,
        height: 900,
        title: "Shopify Account Automator",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    // Bật server Express tại đây để ứng dụng có thể truy cập localhost:3000 
    server = expressApp.listen(3000, '127.0.0.1', () => {
        win.loadURL('http://127.0.0.1:3000');
    });

    win.on('closed', () => {
        if (server) server.close();
    });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});