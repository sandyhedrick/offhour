import '@fontsource-variable/bodoni-moda/opsz.css';
import '@fontsource-variable/hanken-grotesk/index.css';
import { Gallery } from './gallery.js';
import { BRAND, ROOMS, ORDER, PRODUCTS, CHECKOUT_URL } from './catalog.js';
const $ = id => document.getElementById(id),
  BASE = import.meta.env.BASE_URL,
  money = n =>
    new Intl.NumberFormat(BRAND.locale, {
      style: 'currency',
      currency: BRAND.currency,
      maximumFractionDigits: 0,
    }).format(n);
const el = h => {
  const t = document.createElement('template');
  t.innerHTML = h.trim();
  return t.content.firstElementChild;
};
$('home').textContent = BRAND.name;
$('load-name').innerHTML = [...BRAND.name].map((c, i) => `<span style="--i:${i}">${c}</span>`).join('');
const CLOSE = '<svg viewBox="0 0 24 24"><path d="M4 4l16 16M20 4L4 20"/></svg>',
  shot = (id, c, d) => `${BASE}thumbs/${id}-${c}${d ? '-d' : ''}.webp`,
  inRoom = r => Object.keys(PRODUCTS).filter(id => PRODUCTS[id].room === r);

// ---------- state ----------
const KEY = 'offhour-bag',
  pick = {};
let bag = [];
try {
  // Private windows can refuse storage; the bag then lasts for the visit only.
  bag = (JSON.parse(localStorage.getItem(KEY)) || []).filter(l => PRODUCTS[l.id]?.colors[l.c] && l.q > 0);
} catch {
  bag = [];
}
const chosen = id => (pick[id] ||= { c: 0, size: null });
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(bag));
  } catch {
    // Storage is off or full: keep the bag in memory.
  }
  drawBag();
};
let say;
const toast = m => {
  $('toast').textContent = m;
  $('toast').classList.add('on');
  clearTimeout(say);
  say = setTimeout(() => $('toast').classList.remove('on'), 2600);
};

let g;
try {
  g = new Gallery($('view'));
} catch (e) {
  console.error(e);
}

// ---------- overlays ----------
let overlay = null,
  back = null;
function show(id, on) {
  const n = $(id);
  n.classList.toggle('on', on);
  n.inert = !on;
  if (on) {
    overlay && overlay !== id && show(overlay, false);
    back ||= document.activeElement;
    overlay = id;
    n.querySelector('button, a')?.focus({ preventScroll: true });
  } else if (overlay === id) {
    overlay = null;
    back?.focus?.({ preventScroll: true });
    back = null;
  }
  document.body.dataset.overlay = overlay || '';
  if (id === 'panel') {
    $('viewer').inert = !on;
    document.body.classList.toggle('focus', on);
    if (!on) g?.setOpen(null);
  }
}

function openProduct(id) {
  const p = PRODUCTS[id],
    s = chosen(id),
    n = $('panel');
  const mates = inRoom(p.room),
    after = mates[(mates.indexOf(id) + 1) % mates.length],
    q = PRODUCTS[after];
  n.innerHTML = `<button class="x" aria-label="Close">${CLOSE}</button>
    <div class="intro"><h2>${p.name}</h2><p class="price">${money(p.price)}</p><p class="text">${p.text}</p></div>
    <fieldset><legend>Colour<span id="c-name">${p.colors[s.c].name}</span></legend><div class="sw">${p.colors.map((c, i) => `<label title="${c.name}"><input type="radio" name="col" value="${i}" ${i === s.c ? 'checked' : ''}><i style="background:${c.hex} url(${shot(id, i, 1)}) center / 300%"></i><span class="sr">${c.name}</span></label>`).join('')}</div></fieldset>
    <fieldset id="sizes"><legend>Size<span id="s-name">${s.size || 'Choose one'}</span></legend><div class="sz">${p.sizes.map(z => `<label><input type="radio" name="size" value="${z}" ${z === s.size ? 'checked' : ''}><i>${z}</i></label>`).join('')}</div></fieldset>
    <button class="buy" id="add">Add to bag</button>
    <figure><img id="macro" src="${shot(id, s.c, 1)}" alt="Close-up of the fabric" width="640" height="640"></figure>
    <dl>${p.details.map((d, i) => `<div><dt>${['Fabric', 'Fit', 'Care'][i] || 'Detail'}</dt><dd>${d}</dd></div>`).join('')}</dl>
    <button class="after"><img src="${shot(after, 0)}" alt="" width="480" height="600"><span><em>Next in this room</em><b>${q.name}</b></span></button>`;
  n.querySelector('.after').onclick = () => g.visit(q.room, after);
  n.querySelector('.x').onclick = () => show('panel', false);
  n.querySelectorAll('[name=col]').forEach(
    i =>
      (i.onchange = () => {
        s.c = +i.value;
        $('c-name').textContent = p.colors[s.c].name;
        $('macro').src = shot(id, s.c, 1);
        g.setColor(id, p.colors[s.c].hex);
      }),
  );
  n.querySelectorAll('[name=size]').forEach(
    i =>
      (i.onchange = () => {
        s.size = $('s-name').textContent = i.value;
        $('sizes').classList.remove('need');
      }),
  );
  $('add').onclick = () => {
    if (!s.size) {
      $('sizes').classList.add('need');
      $('sizes').querySelector('input').focus();
      return;
    }
    const l = bag.find(b => b.id === id && b.c === s.c && b.size === s.size);
    l ? l.q++ : bag.push({ id, c: s.c, size: s.size, q: 1 });
    save();
    toast(`${p.name}, ${s.size}, added to your bag`);
  };
  show('panel', true);
  n.scrollTop = 0;
  measure();
  g.setOpen(id);
}
const measure = () => {
  if (!g) return;
  const r = $('panel').getBoundingClientRect(),
    side = innerWidth > 820;
  g.panel = side ? { x: r.width / innerWidth, y: 0 } : { x: 0, y: (r.height / innerHeight) * 0.7 };
};
addEventListener('resize', measure);

function drawBag() {
  $('bag-n').textContent = bag.reduce((a, l) => a + l.q, 0);
  const total = bag.reduce((a, l) => a + l.q * PRODUCTS[l.id].price, 0);
  $('bag').innerHTML =
    `<button class="x" aria-label="Close bag">${CLOSE}</button><h2>Bag</h2>` +
    (bag.length
      ? `<div class="lines">${bag
          .map((l, i) => {
            const p = PRODUCTS[l.id];
            return `<div class="line"><img src="${shot(l.id, l.c)}" alt="" width="480" height="600"><div><b>${p.name}</b><span>${p.colors[l.c].name}, ${l.size}</span><div class="q"><button data-d="-1" data-i="${i}" aria-label="One fewer ${p.name}">−</button><output>${l.q}</output><button data-d="1" data-i="${i}" aria-label="One more ${p.name}">+</button></div></div><span>${money(p.price * l.q)}</span></div>`;
          })
          .join(
            '',
          )}</div><div class="sum"><span>Total</span><b>${money(total)}</b></div><button class="buy" id="pay">Go to checkout</button><p id="pay-note" role="status"></p>`
      : `<p class="text">Nothing here yet. Click any piece in the store to see it up close.</p>`);
  $('bag').querySelector('.x').onclick = () => show('bag', false);
  $('bag')
    .querySelectorAll('.q button')
    .forEach(
      b =>
        (b.onclick = () => {
          const i = +b.dataset.i,
            d = b.dataset.d;
          bag[i].q += +d;
          if (bag[i].q < 1) bag.splice(i, 1);
          save();
          ($('bag').querySelector(`[data-i="${i}"][data-d="${d}"]`) || $('bag').querySelector('.x')).focus();
        }),
    );
  const pay = $('pay');
  if (pay)
    pay.onclick = () => {
      if (CHECKOUT_URL) location.href = CHECKOUT_URL;
      else
        $('pay-note').textContent =
          'Payments are not connected in this build yet. Your bag stays saved on this device.';
    };
}
$('list').innerHTML =
  `<div class="head"><span>${Object.keys(PRODUCTS).length} pieces in four rooms</span><button class="x" aria-label="Back to the store">${CLOSE}</button></div>` +
  ORDER.map(
    r =>
      `<section><header><h2>${ROOMS[r].title}</h2><p>${ROOMS[r].note}</p></header><div class="grid">${inRoom(r)
        .map(id => {
          const p = PRODUCTS[id];
          return `<button data-id="${id}"><span class="pic"><img loading="lazy" src="${shot(id, 0)}" alt="" width="480" height="600"><img loading="lazy" src="${shot(id, 0, 1)}" alt="" width="640" height="640"></span><b>${p.name}</b><em>${money(p.price)}</em></button>`;
        })
        .join('')}</div></section>`,
  ).join('');
$('list').querySelector('.x').onclick = () => show('list', false);
$('list')
  .querySelectorAll('[data-id]')
  .forEach(
    b =>
      (b.onclick = () => {
        show('list', false);
        g.visit(PRODUCTS[b.dataset.id].room, b.dataset.id);
      }),
  );
$('list-btn').onclick = () => show('list', overlay !== 'list');
$('bag-btn').onclick = () => show('bag', overlay !== 'bag');
$('shade').onclick = () => overlay && show(overlay, false);
drawBag();

// ---------- walking ----------
$('rooms').append(
  ...ORDER.map(id => {
    const b = el(`<button data-id="${id}">${ROOMS[id].title}</button>`);
    b.onclick = () => {
      overlay && show(overlay, false);
      if (g.room?.id === id) g.to(0);
      else g.go(id);
    };
    return b;
  }),
);
$('home').onclick = () => {
  overlay && show(overlay, false);
  g.room?.id === ORDER[0] ? g.to(0) : g.go(ORDER[0]);
};
$('prev').onclick = () => {
  overlay && show(overlay, false);
  g.step(-1);
};
$('next').onclick = () => {
  overlay && show(overlay, false);
  g.step(1);
};
const FACING = ['Front', 'Three-quarter', 'Side', 'Back, angled', 'Back', 'Back, angled', 'Side', 'Three-quarter'];
$('turn-l').onclick = () => {
  used();
  g.turnBy(-Math.PI / 4);
};
$('turn-r').onclick = () => {
  used();
  g.turnBy(Math.PI / 4);
};
$('zoom-i').onclick = () => {
  used();
  g.zoomBy(1.6);
};
$('zoom-o').onclick = () => {
  g.zoomBy(1 / 1.6);
};
// Say how it works until the shopper has done it once.
let known = false,
  face = 'Front';
const label = () => ($('facing').textContent = known ? face : 'Drag to turn'),
  used = () => {
    if (!known) {
      known = true;
      label();
    }
  };
addEventListener('keydown', e => {
  if (overlay === 'panel' && !e.target.matches('input') && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const k = { ArrowLeft: 'turn-l', ArrowRight: 'turn-r', '+': 'zoom-i', '=': 'zoom-i', '-': 'zoom-o' }[e.key];
    if (k) {
      e.preventDefault();
      return $(k).click();
    }
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) return;
  }
  if (e.key === 'Escape' && overlay) return show(overlay, false);
  if (e.target.matches('input') || overlay === 'list' || overlay === 'bag' || e.metaKey || e.ctrlKey || e.altKey)
    return;
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) {
    e.preventDefault();
    overlay && show(overlay, false);
    g.step(1);
  } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
    e.preventDefault();
    overlay && show(overlay, false);
    g.step(-1);
  }
});
const theme = R => (document.body.dataset.tone = R.id === 'soft' || R.id === 'night' ? 'dark' : 'light');
function stop({ i, stop }) {
  const c = $('caption'),
    R = g.room;
  [...$('ticks').children].forEach((t, k) => t.setAttribute('aria-current', k === i));
  c.classList.remove('in');
  void c.offsetWidth;
  c.classList.add('in');
  if (stop.product) {
    const p = PRODUCTS[stop.product];
    c.innerHTML = `<h1>${p.name}</h1><p><span>${money(p.price)}</span><button>View piece</button></p>`;
    c.querySelector('button').onclick = () => {
      g.to(i);
      openProduct(stop.product);
    };
  } else if (stop.door) {
    const n = ROOMS[R.next];
    c.innerHTML = `<h1>${n.title}</h1><p><span>${n.note}</span><button>Go through</button></p>`;
    c.querySelector('button').onclick = () => g.go(R.next);
  } else
    c.innerHTML = `<h1>${ROOMS[R.id].title}</h1><p><span>${R.id === 'atrium' ? BRAND.line : ROOMS[R.id].note}</span><span class="cue">${g.coarse ? 'Swipe' : 'Scroll'} to walk</span></p>`;
}
if (g) {
  g.addEventListener('room', ({ detail: R }) => {
    theme(R);
    $('room-name').textContent = ROOMS[R.id].name;
    [...$('rooms').children].forEach(b => b.setAttribute('aria-current', b.dataset.id === R.id ? 'page' : 'false'));
    $('ticks').replaceChildren(
      ...R.stops.map((s, i) => {
        const b = el(
          `<button aria-label="${s.product ? PRODUCTS[s.product].name : s.door ? 'Door to ' + ROOMS[R.next].title : 'Entrance'}"></button>`,
        );
        b.onclick = () => {
          overlay && show(overlay, false);
          g.to(i);
        };
        return b;
      }),
    );
  });
  g.addEventListener('facing', e => {
    face = FACING[e.detail];
    label();
  });
  g.addEventListener('used', used);
  g.addEventListener('zoom', ({ detail: z }) => {
    $('zoom-n').textContent = `${z < 1.05 ? 1 : z.toFixed(1)}×`;
    $('zoom-o').disabled = z < 1.01;
    $('zoom-i').disabled = z > 4.45;
  });
  g.addEventListener('theme', ({ detail: R }) => theme(R));
  g.addEventListener('stop', e => stop(e.detail));
  g.addEventListener('pick', e => openProduct(e.detail));
  g.addEventListener('dismiss', () => overlay === 'panel' && show('panel', false));
  g.addEventListener('visit', e => setTimeout(() => openProduct(e.detail), 700));
  g.addEventListener('hover', ({ detail: h }) => {
    const t = $('tag'),
      p = h && PRODUCTS[h.product];
    t.classList.toggle('on', !!h && overlay !== 'panel');
    if (h) t.textContent = p ? p.name : ROOMS[h.door === 'out' ? g.room.next : g.room.prev].title;
  });
  addEventListener(
    'pointermove',
    e => {
      $('tag').style.translate = `${e.clientX}px ${e.clientY}px`;
    },
    { passive: true },
  );
  g.addEventListener('leave', ({ detail }) => {
    $('tag').classList.remove('on');
    $('passage').firstElementChild.textContent = ROOMS[detail.id].title;
    overlay && show(overlay, false);
    document.body.classList.add('moving');
  });
  g.addEventListener('arrived', () => document.body.classList.remove('moving'));
  g.addEventListener('failed', () => {
    document.body.classList.remove('moving');
    toast('That room did not load. Check your connection and try again.');
  });
  g.addEventListener('waiting', e => document.body.classList.toggle('waiting', e.detail));
  g.load(ORDER[0], v => {
    $('load-bar').style.transform = `scaleX(${v})`;
  })
    .then(() => {
      const want = new URLSearchParams(location.search).get('room');
      return g.start(ROOMS[want] ? want : ORDER[0]);
    })
    .then(() => document.body.classList.add('ready'))
    .catch(e => {
      console.error(e);
      $('load-text').textContent = 'The store could not open. Reload the page to try again.';
    });
} else
  $('load-text').textContent =
    'This browser cannot draw the 3D store. Try a current version of Chrome, Edge, Firefox or Safari.';
if (import.meta.env.DEV) {
  window.g = g;
  import('./dev.js');
}
