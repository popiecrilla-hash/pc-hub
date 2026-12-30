const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("desk",{through:v=>ipcRenderer.send("through",!!v),quit:()=>ipcRenderer.send("quit")});
