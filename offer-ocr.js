/* Local screenshot OCR. Only runtime/model downloads leave the browser;
   selected image bytes and recognized text are never sent to a server. */
(function(root) {
  'use strict';
  const unique = values => [...new Set(values)];
  function parse(text) {
    // Trim OCR noise: icon glyphs after addresses (copy button) and box-border pipes.
    const lines = String(text).replace(/\r/g,'').split('\n').map(line=>line.replace(/^[\s|]+|[\s|]+$/g,'').replace(/(?:\s+[&@®©]+)+$/,'').trim()).filter(Boolean);
    const warnings = [];
    const amount = line => [...line.matchAll(/£\s*(\d+(?:[.,]\d{1,2})?)/g)].map(match=>Number(match[1].replace(',','.')));
    const distance = line => [...line.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:miles?|mi)\b/gi)].map(match=>Number(match[1].replace(',','.')));
    function choose(extract, preferred, label) {
      const preferredValues = unique(lines.filter(line=>preferred.test(line)).flatMap(extract));
      const all = unique(lines.flatMap(extract));
      if (preferredValues.length === 1) return preferredValues[0];
      if (!preferredValues.length && all.length === 1) return all[0];
      warnings.push(all.length ? `Several ${label} found. Check and enter the total manually.` : `Could not identify ${label}. Enter it manually.`);
      return null;
    }
    const fee = choose(amount,/\btotal\b|\byou(?:'|’)ll earn\b|\bestimated earnings\b/i,'payments');
    const miles = choose(distance,/\btotal\b.*\b(?:distance|miles?|mi)\b|\btotal distance\b/i,'distances');
    let section = null, pickup = [], dropoffs = [], current = [];
    // Wrapped lines are joined with commas, except where the wrap splits a postcode ("M12" / "6DA") or a house number ("2" / "Aines Street").
    const join = parts => parts.reduce((out,part)=>!out?part:(/\b[A-Z]{1,2}\d[A-Z\d]?$/i.test(out)&&/^\d[A-Z]{2}\b/i.test(part))||/(?:^|[\s,])\d+[A-Za-z]?$|\s[-–]$/.test(out)?out+' '+part:out+', '+part,'');
    // The copy icon after an address is sometimes read as a stray letter; digits/letters are sometimes swapped inside a postcode's last two letters.
    const swaps = {'8':'B','5':'S','0':'O','1':'I','2':'Z','6':'G'};
    const tidy = value => value.replace(/(\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})[,\s]+[a-z]$/,'$1')
      .replace(/\b([A-Z]{1,2}\d[A-Z\d]?\s\d)([A-Z0-9])([A-Z0-9])\b/g,(all,head,x,y)=>{const a=x in swaps?swaps[x]:x,b=y in swaps?swaps[y]:y;return /^[A-Z]{2}$/.test(a+b)?head+a+b:all;});
    const flush = () => {
      const value = tidy(join(current).replace(/,\s*,/g,',').trim());
      if (value && section === 'pickup') pickup.push(value);
      if (value && section === 'dropoff') dropoffs.push(value);
      current = [];
    };
    for (const line of lines) {
      // Just Eat's own layout: "1 pickup: Restaurant" / "2 pickups: Restaurant" / "1 delivery: Customer", then address lines, then "Arrive at …".
      const stop = line.match(/(?:^|\s)\d+\s*(pick[ -]?ups?|deliver(?:y|ies))\s*[:;]\s*(.*)$/i);
      if (stop) { flush();section=/^deliver/i.test(stop[1])?'dropoff':'pickup';if(section==='pickup'&&stop[2])current.push(stop[2]);continue; } // customer names are deliberately not kept
      const marker = line.match(/^(?:\d+[.)]?\s*)?(pick[ -]?up(?:\s+(?:address|location))?|collection(?:\s+(?:address|point))?|collect(?:\s+from)?|restaurant|drop[ -]?off(?:\s+(?:address|location))?|deliver(?:y)?\s+(?:to|address)|customer(?:\s+address)?)(?:\s*\d+)?\s*(?::|[-–])?\s*(.*)$/i);
      if (marker) { flush();section=/^(?:drop|deliver|customer)/i.test(marker[1])?'dropoff':'pickup';if(marker[2])current.push(marker[2]);continue; }
      if (/^(?:arrive at|accept|decline|confirm|offer expires|includes bonus|delivery code|age-restricted|earnings|total|distance|estimated|[£\d]+\s*(?:miles?|mi|min|minutes)|directions|order details|delivery details)\b/i.test(line) || /^£/.test(line)) {flush();section=null;continue;}
      if (section && current.length<5) current.push(line);
    }
    flush();
    if (!pickup.length) warnings.push('Pickup could not be identified. Check the address details.');
    if (!dropoffs.length) warnings.push('No clearly labelled drop-off address found. Add it if shown.');
    const hasPostcode = value => /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/i.test(value);
    pickup.forEach((value,index)=>{if(!hasPostcode(value))warnings.push('Check the postcode for pickup '+(index+1)+'.');});
    dropoffs.forEach((value,index)=>{if(!hasPostcode(value))warnings.push('Check the postcode for drop-off '+(index+1)+'.');});
    // Several pickups are kept, one per line; traffic then falls back to the mileage estimate.
    // Just Eat's own arrival estimates, one per stop in order ("Arrive at 5:18 PM"), as minutes after midnight; plus any clock-like
    // text (the phone's status-bar time) so the estimate can be anchored to when the screenshot was taken.
    const arrivals=[];
    for (const line of lines) {
      const m=line.match(/arrive\s*at\s*(\d{1,2})\s*[:.]\s*(\d{2})\s*(?:([ap])\.?\s*m)?/i);
      if (!m) continue;
      let hour=+m[1];const minute=+m[2];
      if (minute>59||hour>23) continue;
      if (m[3]) { if (hour<1||hour>12) continue; hour=hour%12+(/p/i.test(m[3])?12:0); }
      arrivals.push(hour*60+minute);
    }
    // The status-bar clock sits in the first few lines (it can share a line with a map label); the Accept button countdown (0:21) does not count.
    const clocks=lines.slice(0,15).filter(line=>!/arrive/i.test(line)).map(line=>line.match(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])(?!\s*[ap]\.?m)/i)).filter(m=>m&&+m[1]<24&&+m[2]<60).map(m=>+m[1]*60+ +m[2]);
    return {fee,miles,pickup:pickup.join('\n'),dropoffs,arrivals,clocks,warnings};
  }
  // Engine, core and English model ship with the app (vendor/tesseract), so nothing is downloaded from a CDN.
  const base = () => new URL('vendor/tesseract/', document.baseURI).href.replace(/\/$/,'');
  let library;
  function loadLibrary() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!library) library = new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src=base()+'/tesseract.min.js';
      script.onload=()=>root.Tesseract?resolve(root.Tesseract):reject(new Error('OCR software unavailable'));
      script.onerror=()=>reject(new Error('Could not load OCR software'));document.head.appendChild(script);
    }).catch(error=>{library=null;throw error;});
    return library;
  }
  // The reader (engine, 3 MB model) is prepared in the background when the Offer screen opens and kept for a couple of
  // minutes, so choosing a screenshot only pays for the read itself. It is discarded if a read is stopped part-way.
  let workerPromise=null,idleTimer=null,progress=()=>{},lastStage='starting',nativeBroken=false;
  function dropWorker() {
    clearTimeout(idleTimer);const pending=workerPromise;workerPromise=null;
    pending?.then(worker=>worker.terminate()).catch(()=>{});
  }
  // Starting the engine is tried twice: normally, then (if it has not come up within 12 s or fails) with the plainest
  // setup: the worker loaded straight from its file and the non-SIMD core. Some phone WebViews stall on the first route.
  function attempt(engine, extra, limit) {
    const made = engine.createWorker('eng',1,{workerPath:base()+'/worker.min.js',corePath:base(),langPath:base()+'/lang',...extra,
      errorHandler:error=>{lastStage='error: '+String(error?.message||error).slice(0,60);},
      logger:message=>{
        if(message.status!=='recognizing text'){lastStage=String(message.status||'').slice(0,40);const words={'loading tesseract core':'engine','initializing tesseract':'engine','loaded tesseract core':'engine','initialized tesseract':'engine','loading language traineddata':'language data','loaded language traineddata':'language data','initializing api':'language data','initialized api':'language data'};if(words[message.status])progress('Loading reader… '+words[message.status]+(message.progress>0&&message.progress<1?' '+Math.round(message.progress*100)+'%':''),{stage:'load'});}
        if(message.status==='recognizing text'){const percent=Math.round(message.progress*100);progress('Reading screenshot… '+percent+'%',{stage:'read',percent});}}});
    let timer;
    const late=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(new Error('Reader start timed out'));made.then(worker=>worker.terminate()).catch(()=>{});},limit);});
    return Promise.race([made,late]).finally(()=>clearTimeout(timer));
  }
  function prepare() {
    if (root.NativeTracking?.recognizeText && !nativeBroken && !workerPromise) return Promise.resolve(null); // the phone's own reader needs no warm-up
    if (!workerPromise) {
      const created=loadLibrary().then(engine=>attempt(engine,{},12000).catch(()=>{
        root.Diagnostics?.record?.('ocr_retry',{stage:stage()});progress('Loading reader… trying again',{stage:'load'});
        return attempt(engine,{workerBlobURL:false,corePath:base()+'/tesseract-core-lstm.wasm.js'},45000);
      })).then(async worker=>{
        // Sparse-text mode finds text scattered over an app screen (map, big fee, address lists) better than document layout analysis.
        await worker.setParameters({tessedit_pageseg_mode:'11'});return worker;});
      workerPromise=created;created.catch(()=>{if(workerPromise===created)workerPromise=null;});
    }
    clearTimeout(idleTimer);idleTimer=setTimeout(dropWorker,150000);
    return workerPromise;
  }
  // The raw text of any screenshot (offers and shift summaries share the same on-phone reader).
  async function recognize(file,{signal,onProgress=()=>{}}={}) {
    if (!/^image\/(?:png|jpeg|webp|bmp)$/.test(file.type) || file.size>15*1024*1024) throw new Error('Choose a PNG, JPG or WebP screenshot under 15 MB.');
    let bitmap=null,canvas=null,stopped=false;
    // Stopping while the reader is still loading keeps it loading (the next try then starts instantly); only a read in progress is cut off.
    let reading=false;const abort=()=>{stopped=true;if(reading)dropWorker();};
    signal?.addEventListener('abort',abort,{once:true});
    const check=()=>{if(signal?.aborted)throw new DOMException('Reading stopped','AbortError');};
    const render=width=>{
      const scale=Math.min(1,width/bitmap.width,3500/bitmap.height);
      canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      const context=canvas.getContext('2d',{willReadFrequently:true});context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);return context;
    };
    try {
      check();onProgress('Loading reader…',{stage:'load'});progress=onProgress;
      // The Android app reads with the phone's own text recognizer (fast, offline). The bundled web engine is the fallback.
      const native=typeof root.NativeTracking?.recognizeText==='function'&&!nativeBroken;
      const ready=native?null:prepare();
      bitmap=await createImageBitmap(file);check();
      if(native){
        try{
          render(1080);onProgress('Reading screenshot…',{stage:'read',percent:0});
          const result=await root.NativeTracking.recognizeText(canvas.toDataURL('image/jpeg',.85).split(',')[1]);check();
          if(result.text.trim())return {text:result.text,confidence:90};
          throw new Error('No text found');
        }catch(error){
          if(stopped||error instanceof DOMException)throw error;
          nativeBroken=true;root.Diagnostics?.record?.('ocr_native_failed',{});onProgress('Loading reader…',{stage:'load'});
        }
      }
      const waiting=ready||prepare();
      // 720px wide reads the large Just Eat text (including arrival times) accurately and much faster than full resolution on a phone.
      const context=render(720);
      // Greyscale, and invert light-on-dark screens (Just Eat's dark theme) so the dark-text model reads them.
      const pixels=context.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;let total=0;
      for(let i=0;i<data.length;i+=4){const grey=.299*data[i]+.587*data[i+1]+.114*data[i+2];data[i]=data[i+1]=data[i+2]=grey;total+=grey;}
      if(total/(data.length/4)<128)for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=255-data[i];}
      context.putImageData(pixels,0,0);
      const worker=await waiting;check();onProgress('Reading screenshot…',{stage:'read',percent:0});
      reading=true;const result=await worker.recognize(canvas);reading=false;check();
      return {text:result.data.text,confidence:result.data.confidence};
    } catch (error) {
      if (!stopped && !(error instanceof DOMException)) dropWorker(); // a failed engine is rebuilt next time
      if (!stopped && !(error instanceof DOMException)) root.Diagnostics?.record?.('ocr_failed',{stage:stage()});
      throw error;
    } finally {
      signal?.removeEventListener('abort',abort);bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}
      progress=()=>{};
    }
  }
  async function read(file,options) {
    const {text,confidence}=await recognize(file,options);
    const details=parse(text);
    if(confidence<60)details.warnings.unshift('Text quality was low. Check all extracted details carefully.');
    return details;
  }
  const stage=()=>/^error/.test(lastStage)?'ocr_error':/language|api/.test(lastStage)?'ocr_language':/core|tesseract/.test(lastStage)?'ocr_engine':'ocr_start';
  const api={parse,read,recognize,prepare,stage};if(typeof module!=='undefined')module.exports=api;else root.OfferOCR=api;
})(typeof window==='undefined'?globalThis:window);
