function installMenu() {
  const menu = el('game-menu')
  const toggle = el('menu-toggle')
  const panel = el('menu-panel')
  const screenMode = el('screen-mode')
  const root = document.documentElement
  function updateScreenMode() {
    const active = document.fullscreenElement || root.classList.contains('viewport-fill')
    screenMode.querySelector('img').src = active ? 'menu/exit-fullscreen.png' : 'menu/fullscreen.png'
    screenMode.querySelector('span').textContent = language === 'ru'
      ? (active ? 'Выйти' : 'На весь экран')
      : (active ? 'Exit fullscreen' : 'Fullscreen')
    screenMode.title = root.classList.contains('viewport-fill') ? (language === 'ru' ? 'Выйти из полноэкранного режима' : 'Exit viewport mode') : ''
  }
  document.addEventListener('fullscreenchange', updateScreenMode)
  screenMode.onclick = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else if (root.classList.contains('viewport-fill')) {
      root.classList.remove('viewport-fill')
    } else {
      try {
        await root.requestFullscreen()
      } catch {
        root.classList.add('viewport-fill')
      }
    }
    updateScreenMode()
  }
  let timer
  function hide() {
    clearTimeout(timer)
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    menu.classList.remove('visible')
    if (menu.contains(document.activeElement)) document.activeElement.blur()
  }
  function show() {
    menu.classList.add('visible')
    clearTimeout(timer)
    timer = setTimeout(hide, 10000)
  }
  menu.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') show()
  })
  menu.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') show()
  })
  menu.addEventListener('focusin', show)
  menu.addEventListener('pointerdown', show)
  toggle.onclick = () => {
    if (!panel.hidden) return hide()
    show()
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
  }
  menu.addEventListener('click', event => {
    if (event.target !== toggle) show()
  })
  document.addEventListener('click', event => {
    if (menu.contains(event.target) || !menu.classList.contains('visible')) return
    const open = !panel.hidden
    hide()
    if (open) event.stopPropagation()
  }, true)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      root.classList.remove('viewport-fill')
      updateScreenMode()
      hide()
    }
    else if (menu.contains(event.target)) show()
  })
}
const el = id => document.getElementById(id)
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const percent = n => n + '%'
const stage = el('stage')
const actor = el('actor')
const box = el('window')
const backdropLayer = el('backdrop')
const art = el('art')
const words = el('words')
const speaker = el('speaker')
const text = el('text')
let actorKey, currentArea
const images = new Map()
const storyFonts = Promise.all(['400', '700', 'italic 400', 'italic 700'].map(style =>
  document.fonts.load(style + ' 16px "PT Serif"')
)).then(() => document.fonts.ready).catch(() => {
  el('error').textContent = 'Не удалось загрузить PT Serif. Проверьте папку fonts и перезапустите сервер.'
})
let fontsReady = false
storyFonts.then(() => { fontsReady = true })





function loadImage(file) {
  if (images.has(file)) return images.get(file)
  const img = new Image()
  img.alt = ''
  img.draggable = false
  img.src = file
  const entry = {img}
  entry.ready = img.decode().catch(() => {
    entry.failed = true
    images.delete(file)
  }).then(() => { entry.loaded = true })
  images.set(file, entry)
  return entry
}

function assets(scene, resources) {
  const file = scene.cutscene || scene.background
  const picture = file && file !== 'Тёмный_фон' ? loadImage(file) : null
  const template = !scene.cutscene && resources.templates[scene.template]
  const frame = template?.file ? loadImage(template.file) : null
  const character = scene.cutscene ? null : resources.characters[scene.character]
  const layers = actorLayers(scene, character)
  const body = character?.poses[scene.pose]
  const dressed = scene.character !== 'Эва' || character?.poses[scene.pose]?.startsWith('Эва/') || layers.some(l => l.role === 'Одежда' && l.file)
  const stack = body && dressed ? [body, ...layers.map(l => l.file)].map(loadImage) : []
  return {picture, frame, template, layers, stack}
}

function prepare(state, preview) {
  const current = assets(state.scene, state.resources)
  const needed = [current.picture, current.frame, ...current.stack].filter(Boolean)
  const keep = new Set(needed)
  let prior
  for (const index of [state.index + 1, state.index - 1]) {
    const scene = state.frames[index]
    if (!scene) continue
    const next = assets(scene, state.resources)
    if (preview && index < state.index && next.picture) {
      prior = next.picture
      needed.push(prior)
    }
    for (const entry of [next.picture, next.frame, ...next.stack]) keep.add(entry)
  }
  for (const [file, entry] of images) {
    if (!keep.has(entry)) images.delete(file)
  }
  const pending = needed.filter(entry => !entry.loaded).map(entry => entry.ready)
  if (!fontsReady) pending.push(storyFonts)
  return {current, prior, ready:pending.length && Promise.all(pending)}
}

function placeholder(message) {
  actor.classList.add('placeholder')
  actor.style.aspectRatio = '3 / 4'
  actor.textContent = message
}

function outfitName(scene, character) {
  return scene.outfit || Object.keys(character?.outfits || {})[0]
}

function actorLayers(scene, character) {
  return character?.outfits?.[outfitName(scene, character)] || character?.layers || []
}

function showActor(scene, prepared, offsets) {
  const {layers, stack} = prepared
  const key = JSON.stringify([scene.character, !!scene.cutscene, scene.pose, layers,
    layers.map(layer => offsets[layer.file])])
  if (actorKey === key && actor.firstChild === stack[0]?.img) return
  actorKey = key
  actor.hidden = !scene.character || !!scene.cutscene
  actor.classList.remove('placeholder')
  if (actor.hidden) {
    actor.replaceChildren()
    return
  }
  if (!stack.length) return placeholder('Нет образа или одежды')
  if (stack.some(entry => entry.failed)) return placeholder('Слой недоступен')
  const {naturalWidth: width, naturalHeight: height} = stack[0].img
  actor.style.aspectRatio = width + '/' + height
  const nodes = stack.map(({img}, i) => {
    const layer = layers[i-1]
    const offset = layer ? offsets[layer.file] || layer : {}
    img.style.left = percent((offset.x || 0) * 100 / width)
    img.style.top = percent((offset.y || 0) * 100 / height)
    img.style.width = percent((layer?.width || img.naturalWidth) * 100 / width)
    return img
  })
  actor.replaceChildren(...nodes)
}

function place(element, position) {
  element.style.left = percent(position.x)
  element.style.top = percent(position.y)
  element.style.width = percent(position.scale)
}

function fitText() {
  if (!fontsReady || box.hidden || !currentArea) return
  for (const [node, size] of [[text, currentArea.text.font], [speaker, currentArea.name?.font]]) {
    if (!size || node.hidden) continue
    const parent = node === text ? words : speaker
    node.style.fontSize = size + 'cqw'
    const minimum = node === text ? 2.8 : 1.8
    let font = size
    while (font > minimum && (node.scrollHeight > parent.clientHeight || node.scrollWidth > parent.clientWidth)) {
      font = Math.max(minimum, font - .2)
      node.style.fontSize = font + 'cqw'
    }
  }
}
new ResizeObserver(fitText).observe(box)

// Style ranges use textarea offsets. Text always enters the DOM as plain text.
function baseStyle(settings) {
  return (settings.bold ? 1 : 0) | (settings.italic ? 2 : 0)
}

function textStyles(scene, settings) {
  const value = scene.text || ''
  const styles = new Uint8Array(value.length).fill(baseStyle(settings))
  if (Array.isArray(scene.styles)) {
    for (const range of scene.styles) {
      if (!Array.isArray(range)) continue
      const [start, end, flags] = range
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= value.length &&
          start < end && [0,1,2,3].includes(flags)) styles.fill(flags, start, end)
    }
  }
  return styles
}

function renderText(scene, settings, typing) {
  const value = scene.text || ''
  const styles = textStyles(scene, settings)
  const runs = []
  for (let start = 0; start < value.length;) {
    let end = start + 1
    while (end < value.length && styles[end] === styles[start]) end++
    const span = document.createElement('span')
    span.style.fontWeight = styles[start] & 1 ? 'bold' : 'normal'
    span.style.fontStyle = styles[start] & 2 ? 'italic' : 'normal'
    const content = value.slice(start, end)
    if (typing) {
      const shown = document.createTextNode('')
      const rest = document.createElement('span')
      rest.style.visibility = 'hidden'
      rest.textContent = content
      span.append(shown, rest)
      runs.push({shown, rest, chars:Array.from(content)})
    } else span.textContent = content
    text.append(span)
    start = end
  }
  return runs
}

function framePicture(background, scene, layout) {
  const framing = scene.cutscene ? null : layout.framing
  const fill = framing?.fit === 'cover'
  background.style.objectFit = fill ? 'cover' : 'contain'
  background.style.objectPosition = fill ? percent(framing.x) + ' ' + percent(framing.y) : 'center'
  background.style.transformOrigin = background.style.objectPosition
}

function render(scene, layout, prepared, offsets, settings, typing) {
  const {picture, template, frame} = prepared
  const dark = !picture
  stage.style.backgroundColor = dark ? 'black' : ''
  const background = picture?.img || el('background')
  if (background !== el('background')) {
    el('background').removeAttribute('id')
    background.id = 'background'
    backdropLayer.replaceChildren(background)
  }
  background.hidden = dark
  if (picture?.failed) background.alt = 'Изображение недоступно'
  framePicture(background, scene, layout)
  showActor(scene, prepared, offsets)
  if (!actor.hidden) place(actor, layout.character)
  box.hidden = !template || !!scene.cutscene
  if (box.hidden) {
    text.textContent = ''
    speaker.textContent = ''
    return
  }
  const {width, height} = template
  const position = layout.window || template.position
  const halfHeight = position.scale * height / width * 9 / 32
  place(box, { ...position, y:clamp(position.y, halfHeight, 100 - halfHeight) })
  box.style.aspectRatio = width + ' / ' + height
  if (frame && art.firstChild !== frame.img) art.replaceChildren(frame.img)
  if (!frame) art.replaceChildren()
  const custom = layout.areas[scene.template]
  currentArea = {text:custom?.text || template.text, name:template.name}
  const area = currentArea.text
  for (const side of ['left','right','top','bottom']) words.style[side] = percent(area[side])
  text.style.lineHeight = area.line
  text.style.whiteSpace = area.wrap ? 'pre-wrap' : 'pre'
  text.replaceChildren()
  const runs = renderText(scene, settings, typing)
  words.scrollTop = words.scrollLeft = 0
  const name = currentArea.name
  speaker.hidden = !name || !scene.speaker
  speaker.textContent = name ? scene.speaker || '' : ''
  if (name) {
    speaker.style.left = percent(name.x)
    speaker.style.top = percent(name.y)
    speaker.style.width = percent(name.width)
    speaker.style.height = '6cqw'
  }
  fitText()
  return runs
}



const mediaBase = {
  music: {volume:50, loop:true, fadeIn:0, fadeOut:0},
  sfx: {volume:70, loop:false, start:0, end:null},
  motion: {
    actor:'none', actorTime:0.6, actorOutTime:0.1, actorZoom:10, window:'none', windowTime:0.5,
    text:'instant', speed:35, textTime:0.6, bold:false, italic:false,
    entry:'none', entryTime:0.8, fractureTime:0.55, fractureStrength:5,
    impactTime:0.65, impactStrength:6, delay:0, exit:'none', exitTime:0.8,
    background:'none', duration:3, zoom:10, direction:'left', roundTrip:false,
    returnHome:false, hold:false, repeat:false
  }
}

function mediaSettings(state, group, frame = state.scene) {
  return {...mediaBase[group], ...state.mediaDefaults[group], ...frame[group]}
}

// Resolve the last command, including looped ambience, when seeking in either direction.
function resolveAudio(state) {
  const active = {music:null, sfx:null, once:null}
  for (let index = 0; index <= state.index; index++) {
    const frame = state.frames[index]
    for (const group of ['music','sfx']) {
      const command = frame[group]
      if (!command) continue
      if (command.action === 'stop') active[group] = null
      if (command.action === 'play') {
        const settings = mediaSettings(state, group, frame)
        if (group === 'sfx' && !settings.loop) {
          if (index === state.index) active.once = {settings, frame}
        } else active[group] = {settings, frame}
      } else if (active.music && group === 'music' && command.volume != null) {
        active.music.settings.volume = command.volume
      }
    }
  }
  return active
}

function createAudio(state) {
  const channels = {music:null, sfx:null, once:null, preview:null}
  const playing = new Set()
  let unlocked = false
  let muted = false
  const master = {music:1, sfx:1}
  const owner = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ghostapocalypse.audio') : null
  function silence() {
    unlocked = false
    for (const sound of playing) dispose(sound)
  }
  if (owner) owner.onmessage = silence
  window.addEventListener('pagehide', silence)

  function gain(sound) {
    sound.audio.volume = clamp(sound.level * sound.settings.volume / 100 * master[sound.group], 0, 1)
    sound.audio.muted = muted
  }
  function dispose(sound) {
    cancelAnimationFrame(sound.timer)
    clearTimeout(sound.clipTimer)
    sound.audio.pause()
    playing.delete(sound)
    if (channels[sound.slot] === sound) channels[sound.slot] = null
    if (sound.slot === 'preview') {
      el(sound.group === 'music' ? 'previewMusic' : 'previewSound').textContent = 'Прослушать'
      if (sound.group === 'sfx') el('soundTime').textContent = ''
    }
  }
  function fade(sound, target, seconds, done) {
    cancelAnimationFrame(sound.timer)
    const start = performance.now()
    const initial = sound.level
    function tick(now) {
      const progress = seconds ? clamp((now - start) / (seconds * 1000), 0, 1) : 1
      sound.level = initial + (target - initial) * progress
      gain(sound)
      if (progress < 1) sound.timer = requestAnimationFrame(tick)
      else done?.()
    }
    tick(start)
  }
  function start(slot, group, entry) {
    const {settings, frame} = entry
    if (group === 'music') {
      for (const sound of playing) {
        if (sound.group === 'music' && sound.settings.file === settings.file) dispose(sound)
      }
    }
    const audio = new Audio(settings.file.split('/').map(encodeURIComponent).join('/'))
    const sound = {slot, group, audio, frame, settings, level:0}
    channels[slot] = sound
    playing.add(sound)
    const clipped = group === 'sfx' && (settings.start > 0 || settings.end != null)
    audio.loop = slot !== 'preview' && settings.loop && !clipped
    const failed = () => {
      if (!playing.has(sound)) return
      dispose(sound)
      el('error').textContent = 'Не удалось воспроизвести ' + settings.file
    }
    audio.onerror = failed
    sound.play = () => audio.play().catch(error => {
      if (error.name !== 'AbortError') failed()
    })
    // Some media backends report the end even with native looping enabled.
    function finish() {
      if (channels[slot] !== sound || state.editing && slot !== 'preview') return
      if (slot !== 'preview' && sound.settings.loop) {
        audio.currentTime = sound.settings.start || 0
        sound.play()
      } else if (slot === 'music') sound.ended = true
      else dispose(sound)
    }
    audio.onended = finish
    if (group === 'sfx') {
      const {start, end} = settings
      function checkClip() {
        clearTimeout(sound.clipTimer)
        if (channels[slot] !== sound) return
        if (slot === 'preview' && Number.isFinite(audio.duration)) {
          el('soundTime').textContent = audio.currentTime.toFixed(2) + ' / ' + audio.duration.toFixed(2) + ' с'
        }
        if (end == null || audio.paused || audio.seeking) return
        const remaining = end - audio.currentTime
        if (remaining <= 0) finish()
        else sound.clipTimer = setTimeout(checkClip, remaining * 1000)
      }
      audio.onloadedmetadata = () => {
        if (start >= audio.duration || end != null && (end <= start || end > audio.duration + 0.01)) {
          dispose(sound)
          el('error').textContent = 'Проверьте границы отрывка. Длина файла ' + audio.duration.toFixed(2) + ' с.'
          return
        }
        checkClip()
      }
      audio.ontimeupdate = audio.onplaying = audio.onseeked = checkClip
      if (start > 0) audio.currentTime = start
    }
    fade(sound, 1, slot === 'preview' ? 0 : settings.fadeIn)
    sound.play()
  }
  function sync() {
    if (!unlocked || state.editing) return
    const entries = resolveAudio(state)
    for (const [slot,entry] of Object.entries(entries)) {
      const group = slot === 'once' ? 'sfx' : slot
      const current = channels[slot]
      if (current && entry?.frame === current.frame && entry.settings.file === current.settings.file) {
        current.settings = entry.settings
        gain(current)
        current.audio.loop = entry.settings.loop && !entry.settings.start && entry.settings.end == null
        if (current.audio.paused && !current.ended) current.play()
        continue
      }
      if (current) {
        // A rapid third cue must not leave several outgoing tracks playing.
        if (slot === 'music') {
          for (const sound of playing) {
            if (sound.group === 'music' && sound !== current) dispose(sound)
          }
        }
        channels[slot] = null
        current.audio.loop = false
        const command = state.scene[group]
        const seconds = command?.action === 'stop' || command?.action === 'play'
          ? mediaSettings(state, group).fadeOut : current.settings.fadeOut
        fade(current, 0, current.audio.paused ? 0 : seconds, () => dispose(current))
      }
      if (entry) start(slot, group, entry)
    }
  }
  function unlock() {
    if (unlocked || state.editing) return
    unlocked = true
    owner?.postMessage('play')
    sync()
  }
  document.addEventListener('click', unlock)
  document.addEventListener('keydown', unlock)
  el('mute').onclick = () => {
    muted = !muted
    el('mute').setAttribute('aria-pressed', muted)
    el('mute').querySelector('img').src = muted ? 'menu/sound-off.png' : 'menu/sound-on.png'
    playing.forEach(gain)
  }
  function stopPreview() {
    if (channels.preview) dispose(channels.preview)
  }
  function preview(group, defaults = false) {
    const current = channels.preview
    if (current) {
      stopPreview()
      if (current.group === group) return
    }
    const entry = group === 'music' ? resolveAudio(state).music : {settings:mediaSettings(state, group), frame:state.scene}
    if (!entry?.settings.file) return
    if (defaults) entry.settings.volume = mediaSettings(state, group, {}).volume
    owner?.postMessage('play')
    start('preview', group, entry)
    el(group === 'music' ? 'previewMusic' : 'previewSound').textContent = 'Остановить'
  }
  function modeChanged() {
    stopPreview()
    if (state.editing) {
      for (const sound of playing) {
        if (sound.slot === 'music' && channels.music === sound) sound.audio.pause()
        else dispose(sound)
      }
    } else sync()
  }
  function updatePreviewVolume(group, volume) {
    const sound = channels.preview
    if (sound?.group !== group) return
    sound.settings.volume = volume
    gain(sound)
  }
  return {sync, preview, stopPreview, modeChanged, updatePreviewVolume}
}




function createMotion(state) {
  let bg = el('background')
  const sprite = el('actor')
  const panel = el('window')
  const copy = el('text')
  const shade = el('shade')
  const running = new Set()
  let generation = 0
  let typing = null
  let previous = null
  let waiting = null
  let outgoingPicture = null

  function finishTyping() {
    if (waiting?.typing) {
      waiting.typing = false
      return true
    }
    if (!typing) return false
    cancelAnimationFrame(typing.timer)
    for (const {shown, rest, chars} of typing.runs) {
      shown.data = chars.join('')
      rest.remove()
    }
    typing = null
    return true
  }
  function stopTyping() {
    if (typing) cancelAnimationFrame(typing.timer)
    typing = null
    waiting = null
  }
  function reset() {
    stopTyping()
    outgoingPicture?.remove()
    outgoingPicture = null
    bg.style.clipPath = ''
    for (const animation of running) animation.cancel()
    running.clear()
    copy.style.opacity = ''
    bg.style.transformOrigin = ''
    bg.style.transform = ''
    bg.style.objectFit = ''
    bg.style.objectPosition = ''
  }
  function animate(node, frames, seconds, extra = {}) {
    const animation = node.animate(frames, {
      duration:seconds * 1000, easing:'ease-in-out', fill:'both', ...extra
    })
    running.add(animation)
    return animation
  }
  // Fade on the outgoing image, before the next scene can replace the background.
  function leave(next) {
    generation++
    stopTyping()
    const settings = mediaSettings(state, 'motion', next)
    const outgoing = mediaSettings(state, 'motion')
    if (settings.entry === 'impact') return
    if (outgoing.exit === 'dark' && settings.entry !== 'fracture') {
      return animate(shade, [{opacity:0},{opacity:1}], outgoing.exitTime).finished.catch(() => false)
    }
    const fades = []
    if (!sprite.hidden && (next.cutscene || !next.character) && settings.actor === 'fade') {
      fades.push(animate(sprite, [{opacity:1},{opacity:0}], settings.actorOutTime))
    }
    if (!panel.hidden && (next.cutscene || !next.template) && settings.window !== 'none') {
      copy.replaceChildren()
      el('speaker').textContent = ''
      fades.push(animate(panel, [{opacity:1},{opacity:0}], settings.windowTime))
    }
    if (fades.length) return Promise.all(fades.map(fade => fade.finished)).catch(() => false)
  }
  function reveal(node, effect, duration, same) {
    if (node.hidden || same) return
    if (effect === 'dark') {
      animate(node, [{opacity:0,filter:'brightness(0)'},{opacity:1,filter:'brightness(1)'}], duration)
    } else if (effect === 'fade') {
      animate(node, [{opacity:0},{opacity:1}], duration)
    }
  }
  function write(settings, runs) {
    if (panel.hidden || !copy.textContent) return
    if (settings.text === 'fade') {
      animate(copy, [{opacity:0},{opacity:1}], settings.textTime)
    }
    if (!runs.length) return
    const start = performance.now()
    const job = typing = {runs}
    function tick(now) {
      if (typing !== job) return
      let count = Math.max(0, Math.floor((now - start) * settings.speed / 1000))
      if (count === job.count) {
        job.timer = requestAnimationFrame(tick)
        return
      }
      job.count = count
      for (const {shown, rest, chars} of runs) {
        const length = Math.min(count, chars.length)
        shown.data = chars.slice(0, length).join('')
        rest.textContent = chars.slice(length).join('')
        count -= length
      }
      if (runs.every(run => !run.rest.textContent)) return finishTyping()
      job.timer = requestAnimationFrame(tick)
    }
    job.timer = requestAnimationFrame(tick)
  }
  function framingFor(frame) {
    const framing = frame.cutscene ? null : frame.composition.framing
    return framing?.fit === 'cover' ? framing : {x:50,y:50}
  }
  function returnsToStart(settings) {
    return ['in','out'].includes(settings.background) && settings.roundTrip && !settings.repeat
  }
  function heldZoom() {
    const file = state.scene.cutscene || state.scene.background
    for (let i = state.index - 1; i >= 0; i--) {
      const frame = state.frames[i]
      if ((frame.cutscene || frame.background) !== file) break
      const settings = mediaSettings(state, 'motion', frame)
      if (settings.background === 'none' || returnsToStart(settings)) continue
      if (settings.background === 'in' && settings.hold && !settings.repeat && !settings.roundTrip) {
        return {...framingFor(frame), scale:1 + settings.zoom / 100}
      }
      break
    }
  }
  function pan(settings, x, y, scale, delay) {
    const {direction, returnHome, roundTrip, repeat, duration} = settings
    const centered = direction === 'leftToCenter' || direction === 'rightToCenter'
    const edge = direction === 'right' || direction === 'leftToCenter' ? 0 : 100
    const opposite = 100 - edge
    const home = centered || returnHome
    const route = home ? [x, edge] : [edge, opposite]
    if (home && !centered && roundTrip) route.push(opposite)
    if (home) route.push(x)
    else if (roundTrip && !repeat) route.push(edge)

    // Each leg takes its share of the total travel time, even with an off-center crop.
    const distances = [0]
    for (let i = 1; i < route.length; i++) {
      distances.push(distances[i-1] + Math.abs(route[i] - route[i-1]))
    }
    const distance = distances.at(-1)
    if (!distance) return
    const frames = route.map((position, i) => ({
      objectPosition:position + '% ' + y + '%',
      transform:'scale(' + (home && (i === 0 || i === route.length - 1) ? 1 : scale) + ')',
      offset:distances[i] / distance
    }))
    animate(bg, frames, duration, {
      delay, easing:'linear', iterations:repeat && !centered ? Infinity : 1,
      direction:home ? 'normal' : 'alternate'
    })
  }
  function backdrop(settings, play) {
    const {background, duration, zoom, roundTrip, repeat} = settings
    if (bg.hidden || background === 'reset') return
    const held = heldZoom()
    const returning = returnsToStart(settings)
    if (held && (background === 'none' || returning)) {
      bg.style.objectFit = 'cover'
      bg.style.objectPosition = held.x + '% ' + held.y + '%'
      bg.style.transformOrigin = bg.style.objectPosition
      bg.style.transform = 'scale(' + held.scale + ')'
    }
    if (!play || background === 'none') return
    let delay = settings.delay
    if (settings.entry === 'dark') delay += settings.entryTime
    if (settings.entry === 'impact' && settings.impactStrength) delay = Math.max(delay, settings.impactTime)
    delay *= 1000
    if (background === 'darken' || background === 'lighten') {
      el('stage').style.backgroundColor = 'black'
      const fade = [{opacity:1},{opacity:0}]
      animate(bg, background === 'darken' ? fade : fade.reverse(), duration, {delay})
      return
    }
    const scale = 1 + zoom / 100
    if (returning) {
      // Keep the authored fit and any inherited zoom as the underlying style.
      let home = held?.scale ?? 1
      let target = background === 'in' ? home * scale : held ? 1 : home / scale
      let objectFit = bg.style.objectFit
      if (target < 1 && objectFit === 'cover') {
        // Scale the complete image from its cover size, keeping the crop anchor fixed.
        // Shrinking a cover element directly would only shrink the already cropped view.
        const {width, height} = el('stage').getBoundingClientRect()
        const ratio = bg.naturalWidth * height / (bg.naturalHeight * width)
        home = Math.max(ratio, 1 / ratio)
        target = Math.max(1, home / scale)
        objectFit = 'contain'
      }
      animate(bg, [
        {objectFit, transform:'scale(' + home + ')'},
        {objectFit, transform:'scale(' + target + ')'}
      ], duration, {delay, iterations:2, direction:'alternate', fill:'none'})
      return
    }
    const {x,y} = background === 'out' && held ? held : framingFor(state.scene)
    if (background === 'out' && held) bg.style.objectPosition = x + '% ' + y + '%'
    bg.style.transformOrigin = x + '% ' + y + '%'
    const options = {delay, iterations:repeat ? Infinity : roundTrip ? 2 : 1, direction:'alternate'}
    bg.style.objectFit = 'cover'
    if (background === 'pan') {
      pan(settings, x, y, scale, delay)
    } else {
      const peak = background === 'out' && held ? held.scale : scale
      const frames = [{transform:'scale(1)'},{transform:'scale(' + peak + ')'}]
      animate(bg, background === 'in' ? frames : frames.reverse(), duration, options)
    }
  }
  function fracture(old, settings) {
    if (bg.hidden) return
    const layer = el('backdrop')
    const duration = settings.fractureTime
    if (old && old !== bg && !old.hidden && old.naturalWidth) {
      outgoingPicture = old
      layer.prepend(old)
      // Open an irregular slit along the vertical axis over the previous photo.
      const seam = [50,47,51,48,53,49,52,48,50]
      function mask(width) {
        const edge = sign => seam.map((x,i) => (x + sign * width) + '% ' + i * 12.5 + '%')
        return 'polygon(' + [...edge(-1), ...edge(1).reverse()].join(',') + ')'
      }
      const reveal = animate(bg, [{clipPath:mask(0)}, {clipPath:mask(6), offset:.3}, {clipPath:mask(56)}],
        duration * .65, {easing:'cubic-bezier(.65,0,.2,1)'})
      reveal.onfinish = () => {
        if (outgoingPicture !== old) return
        old.remove()
        outgoingPicture = null
        reveal.cancel()
        running.delete(reveal)
      }
    }
    shake(settings.fractureStrength * .06, duration * .45, duration * 550)
  }

  function shake(distance, duration, delay = 0, zoom = distance / 25) {
    if (!distance) return
    // Scale around the center before translating. The extra margin covers the entire shake.
    const hit = (x,y,offset) => ({
      transform:'scale(' + (1 + zoom) + ') translate(' + x * distance + '%,' + y * distance + '%)',
      offset
    })
    animate(el('backdrop'), [
      {transform:'none'}, hit(1,-.35,.12), hit(-.55,.2,.3), hit(.24,-.08,.54), {transform:'none'}
    ], duration, {delay, easing:'ease-out'})
  }

  function draw(enter = false, preview = false) {
    stopTyping()
    const token = ++generation
    const frame = state.scene
    const settings = mediaSettings(state, 'motion')
    const play = enter && (!state.editing || preview)
    const split = play && settings.entry === 'fracture'
    const {current, prior, ready} = prepare(state, split && preview)
    const request = waiting = {typing:play && settings.text === 'type' && !!frame.text && !!current.template}
    function commit() {
      if (generation !== token) return
      const visible = !sprite.hidden
      const framed = !panel.hidden
      const outfit = outfitName(frame, state.resources.characters[frame.character])
      const sameActor = !preview && previous?.character === frame.character &&
        previous?.pose === frame.pose && previous?.outfit === outfit && visible
      const sameWindow = !preview && previous?.template === frame.template && framed
      let old = bg
      if (split && preview) {
        old = prior?.img
        if (old && old !== bg) {
          old.hidden = false
          const source = state.frames[state.index - 1]
          framePicture(old, source, source.composition)
        }
      }
      reset()
      // Set the initial opacity before fitting forces a layout of the new text.
      if (play && settings.text === 'fade') copy.style.opacity = '0'
      const runs = render(frame, state.layout, current, state.offsets, settings, request.typing)
      el('stage').dataset.frame = state.index + 1
      bg = el('background')
      previous = {character:frame.character, pose:frame.pose, outfit, template:frame.template}
      backdrop(settings, play)
      if (!play) return
      if (split) fracture(old, settings)
      if (settings.entry === 'impact' && !bg.hidden) {
        shake(settings.impactStrength * .16, settings.impactTime, 0, settings.impactStrength * .009)
      }
      if (settings.entry === 'dark') {
        animate(shade, [{opacity:1},{opacity:0}], settings.entryTime)
      }
      reveal(panel, settings.window, settings.windowTime, sameWindow && !frame.motion?.window)
      write(settings, runs)
      reveal(sprite, settings.actor, settings.actorTime, sameActor && !frame.motion?.actor)
      if (!sprite.hidden && ['in','out'].includes(settings.actor)) {
        const frames = [{scale:1},{scale:1 + settings.actorZoom / 100}]
        animate(sprite, settings.actor === 'in' ? frames : frames.reverse(), settings.actorTime)
      }
    }
    if (ready) ready.then(commit)
    else commit()
  }
  return {draw, leave, finishTyping, preview:() => draw(true, true)}
}





function defaultComposition(frame, layouts, positions) {
  const layout = structuredClone(layouts[frame.layout] || {
    character:{x:50,y:100,scale:92}, areas:{}
  })
  const character = positions.character[frame.character]
  const window = positions.window[frame.template]
  if (character) layout.character = {...character}
  if (window) layout.window = {...window}
  return layout
}

function createPlayer({story, resources, layouts, offsets, mediaDefaults = {}, positions = {character:{}, window:{}}}) {
  const frames = story.map(frame => {
    const template = frame.type ? frame.type + ' · ' + (frame.size || 'Среднее') : ''
    const composition = frame.composition
      ? structuredClone(frame.composition)
      : defaultComposition({...frame, template}, layouts, positions)
    return {...frame, template, composition}
  })
  const state = { frames, resources, layouts, offsets, positions, mediaDefaults, editing:false, index:0 }
  state.audio = createAudio(state)
  state.motion = createMotion(state)
  state.draw = () => {
    state.scene.composition = state.layout
    state.motion.draw()
  }
  let pending = null
  function jump(index) {
    const target = clamp(index, 0, frames.length - 1)
    if (state.scene && !state.editing && target === state.index && !pending) return
    const outgoing = state.scene && !state.editing && !pending && state.motion.leave(frames[target])
    if (outgoing) {
      pending = outgoing
      outgoing.then(result => {
        if (pending !== outgoing) return
        pending = null
        if (result !== false) showFrame(target)
      })
      return
    }
    pending = null
    showFrame(target)
  }
  function showFrame(index) {
    state.index = index
    state.scene = frames[state.index]
    state.layout = state.scene.composition
    state.audio.stopPreview()
    state.motion.draw(true)
    state.audio.sync()
    if (state.editing) state.refresh()
  }
  state.jump = jump
  function advance() {
    if (!state.motion.finishTyping()) jump(state.index + 1)
  }
  document.addEventListener('keydown', event => {
    if (event.target.closest('dialog') || event.target.matches('input,textarea,select') ||
        event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft') jump(state.index - 1)
    if (event.key === 'ArrowRight') advance()
  })
  el('stage').onclick = event => {
    if (event.target.closest('#game-menu')) return
    if (state.editing) return
    if (state.motion.finishTyping()) return
    const words = el('words')
    if (words.contains(event.target) && (words.scrollHeight > words.clientHeight || words.scrollWidth > words.clientWidth)) return
    const bounds = el('stage').getBoundingClientRect()
    jump(state.index + (event.clientX - bounds.left < bounds.width * .25 ? -1 : 1))
  }
  installMenu()
  jump(0)
  return state
}

const language = new URLSearchParams(location.search).get('lang') === 'ru' ? 'ru' : 'en'
const resources = {
  "characters": {
    "Эва": {
      "poses": {
        "нейтральная": "Эва/нейтральная.png",
        "коварная": "Эва/коварная.png",
        "злорадная": "Эва/злорадная.png",
        "задумчивая": "Эва/задумчивая.png"
      },
      "layers": []
    },
    "Далия": {
      "poses": {
        "измученная": "НПС/Далия_измученная.png"
      },
      "layers": []
    },
    "Рин": {
      "poses": {
        "благоговение": "НПС/Рин_благоговение.png",
        "нейтральная": "НПС/Рин_нейтральная.png",
        "удивление": "НПС/Рин_удивление.png",
        "грусть": "НПС/Рин_грусть.png"
      },
      "layers": []
    },
    "Омега": {
      "poses": {
        "руки_опущены": "Омега/Омега_руки_опущены.png",
        "два_пальца": "Омега/Омега_два_пальца.png",
        "руки_скрещены": "Омега/Омега_руки_скрещены.png"
      },
      "layers": []
    }
  },
  "templates": {
    "Надпись · Малый заголовок": {
      "file": "Окна/окно_мал_заголовок.png",
      "width": 1661,
      "height": 576,
      "position": {
        "x": 50,
        "y": 50,
        "scale": 100
      },
      "text": {
        "left": 9,
        "right": 9,
        "top": 23,
        "bottom": 23,
        "font": 7,
        "line": 1.2,
        "wrap": true
      },
      "name": null
    },
    "Повествование · Малое": {
      "file": "Окна/повествование_маленькое.png",
      "width": 802,
      "height": 278,
      "position": {
        "x": 50,
        "y": 85,
        "scale": 100
      },
      "text": {
        "left": 9,
        "right": 9,
        "top": 22,
        "bottom": 22,
        "font": 4.7,
        "line": 1.28,
        "wrap": true
      },
      "name": null
    },
    "Повествование · Среднее": {
      "file": "Окна/повествование_среднее.png",
      "width": 799,
      "height": 373,
      "position": {
        "x": 50,
        "y": 85,
        "scale": 100
      },
      "text": {
        "left": 9,
        "right": 9,
        "top": 16,
        "bottom": 16,
        "font": 4.7,
        "line": 1.28,
        "wrap": true
      },
      "name": null
    },
    "Слева · Малое": {
      "file": "Окна/диалог_левое_узкое_мал.имя.png",
      "width": 807,
      "height": 303,
      "position": {
        "x": 50,
        "y": 85,
        "scale": 100
      },
      "text": {
        "left": 9,
        "right": 15,
        "top": 37,
        "bottom": 19,
        "font": 4.7,
        "line": 1.28,
        "wrap": true
      },
      "name": {
        "x": 23.17,
        "y": 18.81,
        "width": 22,
        "font": 4.4
      }
    },
    "Справа · Малое": {
      "file": "Окна/диалог_правое_узкое_мал.имя.png",
      "width": 807,
      "height": 303,
      "position": {
        "x": 50,
        "y": 85,
        "scale": 100
      },
      "text": {
        "left": 15,
        "right": 9,
        "top": 37,
        "bottom": 19,
        "font": 4.7,
        "line": 1.28,
        "wrap": true
      },
      "name": {
        "x": 76.7,
        "y": 18.81,
        "width": 22,
        "font": 4.4
      }
    }
  },
  "backgrounds": [
    "Тёмный_фон",
    "фоны/Лондон_до_Очищения.jpeg",
    "фоны/Лондон_в_день_Очищения.jpeg",
    "фоны/День_рождения_Эвы.jpeg",
    "фоны/Разорванное_фото_Эвы.jpeg",
    "фоны/Тварь_в_руинах_Лондона.jpeg",
    "фоны/Разорванное_фото_Эвы_кровь.jpeg",
    "фоны/Салон_машины.jpeg",
    "фоны/Мёртвый_город_за_окном.jpeg"
  ],
  "cutscenes": [
    "Омега/Омега_протягивает_платок.png"
  ]
}

if (language === 'ru') {
  document.documentElement.lang = 'ru'
  document.querySelector('.episodes-link').textContent = '← Главы'
  stage.setAttribute('aria-label', 'Кадр новеллы')
  el('menu-toggle').setAttribute('aria-label', 'Меню')
  el('mute').lastChild.textContent = 'Звук'
  const labels = ['Гардероб', 'Отношения', 'Статистика']
  document.querySelectorAll('#menu-panel button:disabled').forEach((button, index) => {
    button.lastChild.textContent = labels[index]
  })
}

const script = document.createElement('script')
script.src = language + '.js'
script.onload = () => createPlayer({ ...chapter, resources })
script.onerror = () => {
  el('error').textContent = language === 'ru' ? 'Не удалось загрузить главу.' : 'Could not load the chapter.'
}
document.head.append(script)
