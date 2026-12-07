(() => {
  // The same photo in the gallery and the dialog shares its resting position.
  const seeds = new Map();
  const seedStyle = document.createElement('style');
  const stops = [];
  for (let step=0; step<=32; step++) {
    const radius=step/16, warmth=Math.exp(-1.6*radius*radius);
    const rgb=[.59+.40*warmth,.245+.461*warmth,.238+.194*warmth].map(c=>Math.round(c*255));
    stops.push('rgba('+rgb.join(',')+','+(.27+.43*warmth)+') '+(100*radius)+'%');
  }
  seedStyle.textContent = 'html{--wash-stops:'+stops.join(',')+'}';
  for (const img of document.querySelectorAll('.mount img[data-mat-window]')) {
    const edge=Math.floor(Math.random()*4);
    const along=.12+.76*Math.random(), near=.035+.09*Math.random();
    const cx=edge<2 ? (edge===0 ? near : 1-near) : along;
    const cy=edge>=2 ? (edge===2 ? near : 1-near) : along;
    const aspect=Number(img.getAttribute('width'))/Number(img.getAttribute('height'));
    const src=img.dataset.matWindow;
    // Invert the shader's small directional offset, so its first pixel matches CSS.
    seeds.set(src,{x:(cx*aspect+.4)/(aspect+.8),y:(cy+.4)/1.8});
    const selector=':is(.mount,.viewer-picture):has(img[data-mat-window="'+CSS.escape(src)+'"])';
    seedStyle.textContent+=selector+'{--wash-cx:'+cx*100+'%;--wash-cy:'+cy*100+'%;--wash-rx:'+100/aspect+'%}';
  }
  document.head.append(seedStyle);
  const dialog = document.querySelector('.viewer');
  if (dialog) new MutationObserver(stop).observe(dialog,{attributes:true,attributeFilter:['open']});
  const eligible = matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-surface';
  canvas.setAttribute('aria-hidden','true');
  let gl, program, locations, failed = false;
  function setup() {
    gl = canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false});
    if (!gl) return false;
    program = gl.createProgram();
    function attach(type,source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER,'attribute vec2 p; varying vec2 uv; void main(){ uv=vec2(p.x,-p.y)*.5+.5; gl_Position=vec4(p,0.,1.); }');
    attach(gl.FRAGMENT_SHADER,`
      precision mediump float;
      varying vec2 uv;
      uniform vec2 pointer;
      uniform float aspect;
      void main() {
        vec2 d=(uv-pointer)*vec2(aspect,1.);
        vec3 clay=vec3(.59,.245,.238), apricot=vec3(.99,.706,.432);
        vec2 offset=(pointer-.5)*.8;
        float warmth=exp(-1.6*dot(d-offset,d-offset));
        gl_FragColor=vec4(mix(clay,apricot,warmth),.27+.43*warmth);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program,'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
    locations = Object.fromEntries(['pointer','aspect'].map(k=>[k,gl.getUniformLocation(program,k)]));
    return true;
  }
  let host, raf=0, inside=false, x=.5,y=.5, tx=.5,ty=.5, last=0;
  let home;
  function stop() {
    cancelAnimationFrame(raf);
    raf=0; inside=false; host=null; last=0;
    canvas.remove();
  }
  function draw(now) {
    if (!host?.isConnected || !eligible.matches || document.hidden) {stop(); return}
    const dt=Math.min(.5,(now-(last||now-16))/1000);
    last=now;
    const ease=1-Math.exp(-9*dt);
    if (!inside) { tx=home.x; ty=home.y }
    x+=(tx-x)*ease; y+=(ty-y)*ease;

    if (!inside && Math.hypot(tx-x,ty-y)<.001) {stop();return}
    const aspect=host.clientWidth/Math.max(1,host.clientHeight);
    const w=Math.min(900,host.clientWidth), h=Math.max(1,Math.round(w/aspect));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}
    gl.uniform2f(locations.pointer,x,y);
    gl.uniform1f(locations.aspect,aspect);

    gl.drawArrays(gl.TRIANGLES,0,3);
    raf=requestAnimationFrame(draw);
  }
  function track(e) {
    if (!eligible.matches || failed || e.pointerType==='touch') return;
    const frame=e.target.closest?.('.mount,.viewer-picture');
    if (!frame?.querySelector('img[data-mat-window]')) {inside=false;return}
    if (!gl && !setup()) {failed=true;return}
    const rect=frame.getBoundingClientRect();
    tx=(e.clientX-rect.left)/rect.width; ty=(e.clientY-rect.top)/rect.height;
    if (frame!==host) {
      stop();
      host=frame;
      home=seeds.get(frame.querySelector('img[data-mat-window]').dataset.matWindow) || {x:.5,y:.5};
      x=home.x;
      y=home.y;

      inside=true;
      host.prepend(canvas);
      draw(performance.now());
      return;
    }
    inside=true;
    if (!raf) raf=requestAnimationFrame(draw);
  }
  document.addEventListener('pointermove',track,{passive:true});
  document.addEventListener('pointerover',track,{passive:true});
  document.addEventListener('pointerout',e=>{if(!e.relatedTarget)inside=false});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  eligible.addEventListener('change',stop);
  window.addEventListener('blur',stop);
  canvas.addEventListener('webglcontextlost',()=>{failed=true;stop()});
})();
