const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("desk",{through:v=>ipcRenderer.send("through",!!v),quit:()=>ipcRenderer.send("quit"),
 capture:()=>ipcRenderer.invoke("capture"),bind:k=>ipcRenderer.send("bind",k),onTalk:f=>ipcRenderer.on("talk",(e,down)=>f(down))});
