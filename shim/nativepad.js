// Fallback: if the WebView Gamepad API reports no pad but the native wrapper sees one, synthesize a standard-mapping pad.
(function(){
  if(!window.NativePad||!navigator.getGamepads) return;
  var real=navigator.getGamepads.bind(navigator);
  navigator.getGamepads=function(){
    var r=real(); for(var i=0;r&&i<r.length;i++){ if(r[i]) { window.__padSource='web'; return r; } }
    var s=''; try{s=window.NativePad.pad();}catch(e){}
    if(!s){ window.__padSource='none'; return r; }
    window.__padSource='native';
    var pa=s.split(','); var bs=pa[0].split('').map(function(c){return {pressed:c==='1',touched:c==='1',value:c==='1'?1:0};});
    return [{id:'native-pad (standard)',index:0,connected:true,mapping:'standard',timestamp:performance.now(),
      axes:[+pa[1],+pa[2],+pa[3],+pa[4]],buttons:bs},null,null,null];
  };
})();
