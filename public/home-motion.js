// Deform one continuous mesh so the head and paws move without cut-out seams.
export function mountHomeMotion() {
  const home = document.querySelector('#home');
  const stage = document.querySelector('.hero-stage');
  const canvas = document.querySelector('#hero-motion');
  const image = document.querySelector('.hero-cat');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true });
  let draw = () => {};
  let x = 0, y = 0, targetX = 0, targetY = 0, frame = 0;
  function tick() {
    frame = 0;
    x += (targetX - x) * .12;
    y += (targetY - y) * .12;
    stage.style.setProperty('--turn-x', `${-y * 2.2}deg`);
    stage.style.setProperty('--turn-y', `${x * 3.5}deg`);
    stage.dataset.look = `${x.toFixed(2)},${y.toFixed(2)}`;
    draw(x, y);
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > .002) frame = requestAnimationFrame(tick);
  }
  function request() { if (!frame) frame = requestAnimationFrame(tick); }
  function reset() { targetX = targetY = 0; request(); }
  home.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || reduced.matches) return;
    const rect = stage.getBoundingClientRect();
    targetX = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (rect.width / 2)));
    targetY = Math.max(-1, Math.min(1, (event.clientY - rect.top - rect.height / 2) / (rect.height / 2)));
    request();
  });
  home.addEventListener('pointerleave', reset);
  reduced.addEventListener('change', () => { x = y = 0; reset(); });
  window.addEventListener('hashchange', reset);
  if (!gl) return; // Static image and title remain usable without GPU support.
  function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source); gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error('Hero shader unavailable');
    return result;
  }
  try {
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, `
      attribute vec2 uv; varying vec2 tex; uniform vec2 look;
      float region(vec2 p, vec2 center, vec2 radius) {
        vec2 d=(p-center)/radius; return exp(-dot(d,d)*2.0);
      }
      void main() {
        tex=uv;
        float head=region(uv,vec2(.29,.43),vec2(.34,.44));
        float paw=region(uv,vec2(.19,.76),vec2(.12,.15)) + region(uv,vec2(.53,.76),vec2(.12,.15));
        float tail=region(uv,vec2(.85,.45),vec2(.22,.35));
        vec2 delta=look*(vec2(.003,.002)+head*vec2(.014,.009)+paw*vec2(.006,.006)+tail*vec2(.004,.003));
        vec2 p=uv+delta;
        gl_Position=vec4(p.x*2.0-1.0,1.0-p.y*2.0,0,1);
      }`));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
      precision mediump float; varying vec2 tex; uniform sampler2D picture;
      void main(){vec4 c=texture2D(picture,tex); gl_FragColor=vec4(c.rgb,smoothstep(.45,.95,c.a));}`));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    const vertices = [];
    const columns = 48, rows = 32;
    for (let j=0;j<rows;j++) for(let i=0;i<columns;i++) {
      const a=i/columns,b=j/rows,c=(i+1)/columns,d=(j+1)/rows;
      vertices.push(a,b,c,b,a,d,a,d,c,b,c,d);
    }
    const buffer=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
    const location=gl.getAttribLocation(program,'uv'); gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location,2,gl.FLOAT,false,0,0);
    const look=gl.getUniformLocation(program,'look');
    const texture=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    function load() {
      if (!image.naturalWidth) return;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      draw=(a,b)=>{
        const ratio=Math.min(devicePixelRatio || 1,2);
        const width=Math.round(canvas.clientWidth*ratio),height=Math.round(canvas.clientHeight*ratio);
        if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height;gl.viewport(0,0,width,height);}
        gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(look,a,b);gl.drawArrays(gl.TRIANGLES,0,vertices.length/2);
      };
      draw(0,0);stage.classList.add('motion-ready');
      new ResizeObserver(request).observe(canvas);
    }
    if(image.complete) load(); else image.addEventListener('load',load,{once:true});
    canvas.addEventListener('webglcontextlost',()=>stage.classList.remove('motion-ready'));
  } catch { stage.classList.remove('motion-ready'); }
}
