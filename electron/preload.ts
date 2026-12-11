import { contextBridge, ipcRenderer } from "electron"

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld("electronAPI", {
  saveFile: (data: { content: string; filePath?: string }) => ipcRenderer.invoke("save-file", data),
  openFile: () => ipcRenderer.invoke("open-file"),
  ragQuery: (args: any) => ipcRenderer.invoke("rag-query", args),
  gradeAnswer: (args: any) => ipcRenderer.invoke('quiz-grade', args),
  hint: (args: any) => ipcRenderer.invoke('quiz-hint', args),
  log: (payload: any) => ipcRenderer.invoke('log', payload),
  ankiInvoke: (args: { action: string; params?: any; url?: string }) => ipcRenderer.invoke('anki-invoke', args),
})

// Add TypeScript interface for window object
declare global {
  interface Window {
    electronAPI: {
      saveFile: (data: { content: string; filePath?: string }) => Promise<{
        success: boolean
        filePath?: string
        message?: string
      }>
      openFile: () => Promise<{ success: boolean; content?: string; filePath?: string; message?: string }>
      ragQuery: (args: any) => Promise<any>;
      gradeAnswer: (args: any) => Promise<any>;
      hint: (args: any) => Promise<any>;
      log: (payload: any) => Promise<any>;
      ankiInvoke: (args: { action: string; params?: any; url?: string }) => Promise<{ result: any; error: string | null; unreachable?: boolean }>;
    }
  }
}
