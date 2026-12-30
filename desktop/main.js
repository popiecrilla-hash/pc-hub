const {app,BrowserWindow,desktopCapturer,ipcMain,Menu,powerMonitor,screen,session,Tray}=require("electron");
const path=require("path");
const {uIOhook,UiohookKey}=require("uiohook-napi");
/* push-to-talk: only the chosen key is looked at, nothing is recorded or sent */
const NAMES=Object.fromEntries(Object.entries(UiohookKey).map(([n,c])=>[c,n]));
const MODS=["Ctrl","CtrlRight","Alt","AltRight","Shift","ShiftRight","Meta","MetaRight"].map(n=>UiohookKey[n]);
let hooked=false,bound=null,down=false,waiting=null,lone=null,owner=null;
function talk(on){if(on===down)return;down=on;if(owner&&!owner.isDestroyed())owner.send("talk",on)}
function picked(k){const done=waiting;waiting=lone=null;done&&done(k)}
const keyBind=(code,e)=>{const mod=MODS.includes(code),b={type:"key",code,ctrl:!mod&&!!e.ctrlKey,alt:!mod&&!!e.altKey,shift:!mod&&!!e.shiftKey};
 b.name=[b.ctrl&&"Ctrl",b.alt&&"Alt",b.shift&&"Shift",NAMES[code]||"Key "+code].filter(Boolean).join("+");return b};
function hook(){if(hooked)return;hooked=true;
 uIOhook.on("keydown",e=>{const c=e.keycode;
  if(waiting){if(c===UiohookKey.Escape)picked(null);else if(c===UiohookKey.Backspace)picked({clear:true});else if(MODS.includes(c))lone=c;else picked(keyBind(c,e));return}
  if(bound?.type==="key"&&c===bound.code&&(!bound.ctrl||e.ctrlKey)&&(!bound.alt||e.altKey)&&(!bound.shift||e.shiftKey))talk(true)});
 uIOhook.on("keyup",e=>{if(waiting){if(e.keycode===lone)picked(keyBind(lone,e));return}if(bound?.type==="key"&&e.keycode===bound.code)talk(false)});
 // side and middle mouse buttons work too; left and right are left alone
 uIOhook.on("mousedown",e=>{const n=Number(e.button);if(n<3)return;if(waiting)picked({type:"mouse",code:n,name:"Mouse "+n});else if(bound?.type==="mouse"&&n===bound.code)talk(true)});
 uIOhook.on("mouseup",e=>{if(bound?.type==="mouse"&&Number(e.button)===bound.code)talk(false)});
 uIOhook.start();
}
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
 ipcMain.on("bind",(e,k)=>{talk(false);bound=k&&typeof k.code==="number"?k:null;owner=e.sender;if(bound)hook()});
 ipcMain.handle("capture",e=>{talk(false);picked(null);owner=e.sender;hook();return new Promise(r=>waiting=r)});
 powerMonitor.on("lock-screen",()=>talk(false));
 app.on("will-quit",()=>{if(hooked)uIOhook.stop()});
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
  // hold to talk opens the mic only while held; the volume slider changes that friend only
  await run(host,`document.querySelector("#ptt").dispatchEvent(new PointerEvent("pointerdown",{pointerId:1,bubbles:true}))`);
  await until(host,`micOff===false&&document.querySelector("#ptt").classList.contains("on")`,"holding the button unmutes");
  await run(host,`document.querySelector("#ptt").dispatchEvent(new PointerEvent("pointerup",{pointerId:1,bubbles:true}))`);
  await until(host,`micOff===true`,"letting go mutes again");
  await run(host,`document.querySelector("#tiles [data-act=open]").click();const v=document.querySelector("#vol");v.value=30;v.dispatchEvent(new Event("input",{bubbles:true}))`);
  await until(host,`[...peers.values()][0].video.volume===0.3`,"the volume slider works");
  // the menu is open from the slider check: choose a key, then press it
  await run(host,`document.querySelector('[data-act=key]').click()`);await wait(800);
  uIOhook.keyTap(UiohookKey.F8);
  await until(host,`binding&&binding.name==="F8"`,"a push-to-talk key can be chosen");
  uIOhook.keyToggle(UiohookKey.F8,"down");
  await until(host,`micOff===false`,"holding the key opens the mic");
  uIOhook.keyToggle(UiohookKey.F8,"up");
  await until(host,`micOff===true`,"letting go of the key mutes");
  console.log("errors",JSON.stringify(errors));app.exit(0);
 }catch(e){console.log(String(e),JSON.stringify(errors));app.exit(1)}
}
