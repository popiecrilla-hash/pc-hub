const {app,BrowserWindow,desktopCapturer,ipcMain,Menu,screen,session,Tray}=require("electron");
const path=require("path");
const SMOKE=process.argv.includes("--smoke");
let tray=null;
function open(){
 const {x,y,width,height}=screen.getPrimaryDisplay().bounds;
 const win=new BrowserWindow({x,y,width,height,frame:false,transparent:true,resizable:false,hasShadow:false,fullscreenable:false,
  icon:path.join(__dirname,"app","tray.png"),webPreferences:{preload:path.join(__dirname,"preload.js"),backgroundThrottling:false}});
 win.setAlwaysOnTop(true,"screen-saver");
 win.setContentProtection(true); // keeps the floating windows out of what you share
 win.webContents.setWindowOpenHandler(()=>({action:"deny"}));
 win.webContents.on("will-navigate",(e,url)=>{if(!url.startsWith("file:"))e.preventDefault()});
 win.loadFile(path.join(__dirname,"app","index.html"));
 return win;
}
if(!SMOKE&&!app.requestSingleInstanceLock())app.quit();
else app.whenReady().then(()=>{
 session.defaultSession.setDisplayMediaRequestHandler((req,done)=>{
  desktopCapturer.getSources({types:["screen"]}).then(list=>{
   const main=String(screen.getPrimaryDisplay().id);
   done({video:list.find(s=>s.display_id==main)||list[0]});
  }).catch(()=>done({}));
 });
 ipcMain.on("through",(e,v)=>BrowserWindow.fromWebContents(e.sender)?.setIgnoreMouseEvents(v,{forward:true}));
 ipcMain.on("quit",()=>app.quit());
 const win=open();
 if(SMOKE)return smoke(win);
 tray=new Tray(path.join(__dirname,"app","tray.png"));
 tray.setToolTip("SideScreen");
 tray.setContextMenu(Menu.buildFromTemplate([{label:"Show SideScreen",click:()=>win.show()},{label:"Quit",click:()=>app.quit()}]));
 app.on("second-instance",()=>win.show());
});
app.on("window-all-closed",()=>app.quit());

/* build check: two copies join one code and sync, the same way a phone would */
async function smoke(host){
 const errors=[],guest=open();
 const run=(w,js)=>w.webContents.executeJavaScript(js,true);
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const until=async(w,js,what)=>{for(let i=0;i<60;i++){if(await run(w,js))return console.log("OK",what);await wait(1000)}
  throw Error("failed: "+what+" | "+await run(w,"document.body.innerText.slice(0,400)"))};
 try{
  for(const w of[host,guest]){w.webContents.on("console-message",(e,l,m)=>{if(l>2)errors.push(m)});await new Promise(r=>w.webContents.isLoading()?w.webContents.once("did-finish-load",r):r())}
  await run(host,`document.querySelector("#name").value="Host";document.querySelector("[data-go=host]").click()`);
  const code=await run(host,`document.querySelector(".code").textContent`);
  await run(host,`document.querySelector("[data-go=share]").click()`);
  await until(host,`!!document.querySelector(".lobby")`,"host shares the screen");
  await run(guest,`document.querySelector("#name").value="Guest";document.querySelector("[data-go=join]").click()`);
  await run(guest,`document.querySelector("#code").value="${code}";document.querySelector("[data-go=joined]").click()`);
  await until(host,`!!document.querySelector("[data-act=go]:not([disabled])")`,"two copies find each other");
  await run(host,`document.querySelector("[data-act=go]").click()`);
  await until(guest,`[...document.querySelectorAll("video")].some(v=>v.videoWidth>0)`,"the guest sees the host screen");
  console.log("errors",JSON.stringify(errors));app.exit(0);
 }catch(e){console.log(String(e),JSON.stringify(errors));app.exit(1)}
}
