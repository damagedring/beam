// Enqueue a continuous series of native Chromium events rather than introducing
// an artificial Playwright round-trip between every character. The actual DOM
// event stamps are still observed by the tests, never forged.
export function dispatchScannerKeys(session,keys){
 return Promise.all([...keys].flatMap(key=>['keyDown','keyUp'].map(type=>{
  const digit=/^\d$/.test(key);
  const expectedCode=key==='Enter'?'Enter':key==='Shift'?'ShiftLeft':key==='['?'BracketLeft':key===']'?'BracketRight':digit?'Digit'+key:'Key'+key.toUpperCase();
  return session.send('Input.dispatchKeyEvent',{type,key,code:expectedCode,
   windowsVirtualKeyCode:key==='Enter'?13:key==='Shift'?16:key==='['?219:key===']'?221:key.charCodeAt(0),
   ...(type==='keyDown'&&key.length===1?{text:key}:{}),
  });
 })));
}

export async function trustedScanner(page,code){
 const session=await page.context().newCDPSession(page);
 try{await dispatchScannerKeys(session,[...code,'Enter']);}
 finally{await session.detach();}
}
