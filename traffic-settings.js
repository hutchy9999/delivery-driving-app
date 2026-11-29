'use strict';

// Device-only Google traffic settings (key, on/off, monthly counter); excluded from backups. There is no Settings screen for
// it any more: the Just Eat arrival times are the estimate, and this stays dormant (off) unless the keys are set by hand.
const TrafficSettings = (() => {
  // Just Eat's arrival times are now the default estimate, so Google traffic is off unless chosen again in Settings.
  // One-time switch-off for devices that had it enabled earlier; the saved key is kept so it can be turned back on.
  try{if(localStorage.getItem('sp.etaDefault')!=='1'){localStorage.setItem('sp.trafficEnabled','false');localStorage.setItem('sp.etaDefault','1');}}catch{}
  function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
  const config=()=>({key:read('sp.googleRoutesKey',''),enabled:read('sp.trafficEnabled',false)===true});
  const month=()=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit'}).format(new Date());
  function usage(){const saved=read('sp.trafficUsage',{});return {month:month(),count:saved.month===month()&&Number.isInteger(saved.count)&&saved.count>=0?saved.count:0,limit:4500};}
  return {config,usage};
})();
