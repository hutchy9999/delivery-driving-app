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
    const flush = () => {
      const value = join(current).replace(/,\s*,/g,',').trim();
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
    return {fee,miles,pickup:pickup.join('\n'),dropoffs,warnings};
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
  async function read(file,{signal,onProgress=()=>{}}={}) {
    if (!/^image\/(?:png|jpeg|webp|bmp)$/.test(file.type) || file.size>15*1024*1024) throw new Error('Choose a PNG, JPG or WebP screenshot under 15 MB.');
    let worker=null,bitmap=null,canvas=null;
    const abort=()=>{if(worker)worker.terminate().catch(()=>{});};
    signal?.addEventListener('abort',abort,{once:true});
    const check=()=>{if(signal?.aborted)throw new DOMException('Reading stopped','AbortError');};
    try {
      check();onProgress('Loading reader…');
      const engine=await loadLibrary();check();
      worker=await engine.createWorker('eng',1,{workerPath:base()+'/worker.min.js',corePath:base(),langPath:base()+'/lang',logger:message=>{if(message.status==='recognizing text')onProgress('Reading screenshot… '+Math.round(message.progress*100)+'%');}});check();
      // Sparse-text mode finds text scattered over an app screen (map, big fee, address lists) better than document layout analysis.
      await worker.setParameters({tessedit_pageseg_mode:'11'});check();
      bitmap=await createImageBitmap(file);check();
      // 800px wide reads the large Just Eat text accurately and several times faster than full resolution on a phone.
      const scale=Math.min(1,800/bitmap.width,3500/bitmap.height);
      canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      // Greyscale, and invert light-on-dark screens (Just Eat's dark theme) so the dark-text model reads them.
      const pixels=context.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;let total=0;
      for(let i=0;i<data.length;i+=4){const grey=.299*data[i]+.587*data[i+1]+.114*data[i+2];data[i]=data[i+1]=data[i+2]=grey;total+=grey;}
      if(total/(data.length/4)<128)for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=255-data[i];}
      context.putImageData(pixels,0,0);
      const result=await worker.recognize(canvas);check();
      const details=parse(result.data.text);
      if(result.data.confidence<60)details.warnings.unshift('Text quality was low. Check all extracted details carefully.');
      return details;
    } finally {
      signal?.removeEventListener('abort',abort);bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}
      if(worker)await worker.terminate().catch(()=>{});
    }
  }
  const api={parse,read};if(typeof module!=='undefined')module.exports=api;else root.OfferOCR=api;
})(typeof window==='undefined'?globalThis:window);
