// Minimal offline shim for window.pillowfort.storage (backed by localStorage)
(function(){
  const P='pf:';
  const st={
    async get(k,d){ try{const r=localStorage.getItem(P+k); return r===null?(d===undefined?null:d):JSON.parse(r);}catch(e){return d===undefined?null:d;} },
    async set(k,v){ try{localStorage.setItem(P+k,JSON.stringify(v));}catch(e){} return v; },
    async delete(k){ try{localStorage.removeItem(P+k);}catch(e){} },
    async clear(){ try{Object.keys(localStorage).filter(k=>k.startsWith(P)).forEach(k=>localStorage.removeItem(k));}catch(e){} },
    async keys(){ try{return Object.keys(localStorage).filter(k=>k.startsWith(P)).map(k=>k.slice(P.length));}catch(e){return [];} },
    onAutoSave(cb,o){ return function(){}; }
  };
  window.pillowfort=window.pillowfort||{}; window.pillowfort.storage=st;
})();
