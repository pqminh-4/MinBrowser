import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type ContextMenuRenderPayload } from '@minbrowser/shared';

const contextMenuApi = {
  onRender: (cb: (payload: ContextMenuRenderPayload) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: ContextMenuRenderPayload) => cb(payload);
    ipcRenderer.on(IPC.CONTEXT_MENU_RENDER, listener);
    return () => ipcRenderer.removeListener(IPC.CONTEXT_MENU_RENDER, listener);
  },
  select: (id: string) => ipcRenderer.send(IPC.CONTEXT_MENU_SELECT, id),
  dismiss: () => ipcRenderer.send(IPC.CONTEXT_MENU_DISMISS),
};

export type MinContextMenuApi = typeof contextMenuApi;

contextBridge.exposeInMainWorld('minContextMenu', contextMenuApi);
