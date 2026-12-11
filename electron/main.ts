import { app as electronApp, BrowserWindow, ipcMain, dialog, Menu, MenuItemConstructorOptions, net } from "electron"
import * as path from "path"
import * as fs from "fs"
import { spawn, ChildProcess } from 'child_process';
const serve = require("electron-serve")

// Determine if we're in development or production
const isDev = process.env.NODE_ENV === "development"
console.log("Running in", isDev ? "development" : "production", "mode")
const appServe = !isDev ? serve({ directory: ".next-build" }) : null

// Keep a global reference of the window object to avoid garbage collection
let mainWindow: BrowserWindow | null = null
let apiProcess: ChildProcess | null = null;

function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const net = require('net');
    const tester = net.createServer()
      .once('error', (err: any) => {
        if (err.code === 'EADDRINUSE') resolve(true);
        else resolve(false);
      })
      .once('listening', () => {
        tester.close();
        resolve(false);
      })
      .listen(port);
  });
}

async function waitForServerReady(port: number, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await isPortInUse(port)) return true;
    await new Promise(res => setTimeout(res, 200));
  }
  return false;
}

function createWindow() {
  // Create the browser window
  mainWindow = new BrowserWindow({
    width: 1350,
    height: 750,
    center: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
    // Set app icon
    icon: path.join(__dirname, "../assets/Sophia.png"),
  })

  // Hide or show the menu bar based on environment
  mainWindow.setMenuBarVisibility(isDev ? false : true);
  mainWindow.setAutoHideMenuBar(isDev ? true : false);

  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    // { role: 'appMenu' }
    ...(isMac ? [{
      label: electronApp.name,
      submenu: [
        { role: 'about' as const },
        { type: 'separator' as const },
        { role: 'services' as const },
        { type: 'separator' as const },
        { role: 'hide' as const },
        { role: 'hideOthers' as const },
        { role: 'unhide' as const },
        { type: 'separator' as const },
        { role: 'quit' as const }
      ]
    }] : []),
    // { role: 'fileMenu' }
    {
      label: 'File',
      submenu: [
        isMac ? { role: 'close' as const } : { role: 'quit' as const }
      ]
    },
    // { role: 'editMenu' }
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        ...(isMac ? [
          { role: 'pasteAndMatchStyle' as const },
          { role: 'delete' as const },
          { role: 'selectAll' as const },
          { type: 'separator' as const },
          {
            label: 'Speech',
            submenu: [
              { role: 'startSpeaking' as const },
              { role: 'stopSpeaking' as const }
            ]
          }
        ] : [
          { role: 'delete' as const },
          { type: 'separator' as const },
          { role: 'selectAll' as const }
        ])
      ]
    },
    // { role: 'viewMenu' }
    {
      label: 'View',
      submenu: [
        { role: 'reload' as const },
        { role: 'forceReload' as const },
        { role: 'toggleDevTools' as const },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const }
      ]
    },
    // { role: 'windowMenu' }
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' as const },
        { role: 'zoom' as const },
        ...(isMac ? [
          { type: 'separator' as const },
          { role: 'front' as const },
          { type: 'separator' as const },
          { role: 'window' as const }
        ] : [
          { role: 'close' as const }
        ])
      ]
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'Learn More',
          click: async () => {
            const { shell } = require('electron')
            await shell.openExternal('https://github.com/Study-Notebook')
          }
        }
      ]
    }
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);

  // Load the app
  if (isDev) {
    // In development, load from the local server
    // Check if port 3000 is in use, if so try 3001
    const tryLoadURL = async (url: string): Promise<void> => {
      try {
        await mainWindow!.loadURL(url)
        console.log(`Successfully loaded ${url}`)
        // Open DevTools only if needed (can be controlled by an environment variable)
        if (process.env.OPEN_DEVTOOLS === 'true') {
          mainWindow!.webContents.openDevTools()
        }
      } catch (error) {
        console.error(`Failed to load ${url}:`, error)
        if (url.includes('3000')) {
          console.log('Trying port 3001 instead...')
          await tryLoadURL('http://localhost:3001')
        }
      }
    }

    tryLoadURL('http://localhost:3000')
  } else {
    // In production, load from the built files
    appServe(mainWindow).then(() => {
      mainWindow?.loadURL('app://-')
    }).catch((err: Error) => {
      console.error('Failed to load app in production mode:', err)
    })
  }

  // Emitted when the window is closed
  mainWindow.on("closed", () => {
    mainWindow = null
  })
}

// Create window when Electron is ready
electronApp.whenReady().then(async () => {
  // Start Express API server if not already running
  // Not using a separate Express server.js; renderer will call Next.js or IPC directly

  createWindow();

  electronApp.on("activate", () => {
    // On macOS it's common to re-create a window when the dock icon is clicked
    if (mainWindow === null) createWindow();
  });
})

// Quit when all windows are closed, except on macOS
electronApp.on("window-all-closed", () => {
  if (process.platform !== "darwin") electronApp.quit()
})

// Ensure Express server is killed when Electron quits or on exit signals
function shutdownApiProcess() {
  apiProcess?.kill();
  apiProcess = null;
}
electronApp.on('quit', shutdownApiProcess);
process.on('SIGINT', () => { shutdownApiProcess(); process.exit(); });
process.on('SIGTERM', () => { shutdownApiProcess(); process.exit(); });

// Handle file operations
ipcMain.handle("save-file", async (event, { content, filePath }) => {
  try {
    if (!filePath) {
      const { canceled, filePath: selectedPath } = await dialog.showSaveDialog({
        defaultPath: "notes.json",
        filters: [{ name: "JSON Files", extensions: ["json"] }],
      })

      if (canceled || !selectedPath) return { success: false, message: "Operation cancelled" }
      filePath = selectedPath
    }

    fs.writeFileSync(filePath, content)
    return { success: true, filePath }
  } catch (error) {
    return { success: false, message: (error as Error).message }
  }
})

ipcMain.handle("open-file", async () => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [{ name: "JSON Files", extensions: ["json"] }],
    })

    if (canceled || filePaths.length === 0) return { success: false, message: "Operation cancelled" }

    const content = fs.readFileSync(filePaths[0], "utf8")
    return { success: true, content, filePath: filePaths[0] }
  } catch (error) {
    return { success: false, message: (error as Error).message }
  }
})

// Forward AnkiConnect requests from the renderer. Doing this in the main process avoids CORS,
// since AnkiConnect only allows browser requests from origins listed in its own config.
ipcMain.handle('anki-invoke', async (_event, { action, params, url }: { action: string; params?: any; url?: string }) => {
  try {
    const res = await net.fetch(url || 'http://127.0.0.1:8765', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, version: 6, params: params ?? {} }),
    });
    return await res.json();
  } catch (e: any) {
    return {
      result: null,
      error: 'Could not reach Anki. Open Anki and make sure the AnkiConnect add-on (code 2055492159) is installed.',
      unreachable: true,
    };
  }
});

// Simple logging bridge from renderer -> main (so logs show in terminal)
ipcMain.handle('log', async (_event, payload: any) => {
  try {
    if (typeof payload === 'string') {
      console.log('[RENDERER]', payload);
    } else {
      console.log('[RENDERER]', JSON.stringify(payload));
    }
    return { ok: true };
  } catch (e: any) {
    console.error('[RENDERER][LOG] error', e?.message || e);
    return { ok: false, error: e?.message || String(e) };
  }
});
