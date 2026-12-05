// Gamepad -> DOM menu navigation (A confirm, D-pad/stick move focus across boon cards, Start pause/resume).
(function(){
  var prev={}, armed=false, lastAxis=0, wasOverlay=false;
  function overlay(){ var o=document.querySelectorAll('.overlay-backdrop.show'); return o.length?o[o.length-1]:null; }
  function btns(o){ return Array.prototype.slice.call(o.querySelectorAll('button')); }
  function tick(){
    requestAnimationFrame(tick);
    var pads=navigator.getGamepads?navigator.getGamepads():[]; var p=null;
    for(var i=0;i<pads.length;i++){ if(pads[i]&&pads[i].connected){p=pads[i];break;} }
    if(!p) return;
    var b=function(n){return p.buttons[n]&&p.buttons[n].pressed;};
    var now={a:b(0),start:b(9),l:b(14)||p.axes[0]<-0.6,r:b(15)||p.axes[0]>0.6,u:b(12)||p.axes[1]<-0.6,d:b(13)||p.axes[1]>0.6};
    var o=overlay();
    if(o&&!wasOverlay){ armed=false; } // wait for release after an overlay opens mid-combat
    wasOverlay=!!o;
    if(o&&!armed&&!now.a&&!now.start) armed=true;
    var edge=function(k){return now[k]&&!prev[k];};
    if(o&&armed){
      var list=btns(o); var idx=list.indexOf(document.activeElement);
      if(edge('l')||edge('u')){ idx=idx<=0?list.length-1:idx-1; list[idx]&&list[idx].focus(); }
      else if(edge('r')||edge('d')){ idx=idx+1>=list.length?0:idx+1; list[idx]&&list[idx].focus(); }
      else if(edge('a')){ var t=(idx>=0?list[idx]:(o.querySelector('.cta-btn')||list[0])); t&&t.click(); }
      else if(edge('start')&&o.id==='pause-overlay'){ var r=document.getElementById('btn-resume'); r&&r.click(); }
      if(idx<0&&list.length&&(edge('l')||edge('r')||edge('u')||edge('d'))) list[0].focus();
    } else if(!o&&edge('start')){ var pb=document.getElementById('btn-pause'); pb&&pb.click(); }
    prev=now;
  }
  window.addEventListener('load',function(){requestAnimationFrame(tick);});
})();
