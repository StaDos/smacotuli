// ===== Утиліти =====
const $ = (sel) => document.querySelector(sel);
const fmt = (n) => `${n} ₴`;
const fallbackImg = (title) => `https://placehold.co/400x300/FFF1E4/E8734A?text=${encodeURIComponent(title)}`;

// Глобальний масив товарів
let PRODUCTS = [];
let currentCategory = 'all';

// ===== Завантаження товарів =====
async function fetchProducts() {
  try {
    const res = await fetch('/api/products');
    if (!res.ok) throw new Error('Помилка сервера');
    PRODUCTS = await res.json();
    renderCatalog();
    renderCart();
  } catch (e) {
    console.error("Помилка завантаження товарів", e);
    showToast("Не вдалося завантажити каталог");
  }
}

// ===== Рендер каталогу =====
function renderCatalog() {
  const grid = $('#catalogGrid');
  if (!grid) return;
  
  const filtered = currentCategory === 'all' 
    ? PRODUCTS 
    : PRODUCTS.filter(p => p.category === currentCategory);

  if (filtered.length === 0) {
    grid.innerHTML = '<p style="text-align:center; grid-column: 1/-1; color: #7A6A5D; padding: 40px;">У цій категорії поки що немає товарів 🥺</p>';
    return;
  }

  grid.innerHTML = filtered.map((p, i) => `
    <article class="card" data-id="${p.id}" style="transition-delay:${i * 60}ms">
      <div class="card__img-wrap">
        <img class="card__img"
             src="${p.img}" alt="${p.title}"
             loading="lazy"
             onerror="this.onerror=null;this.src='${fallbackImg(p.title)}'">
      </div>
      <div class="card__body">
        <h3 class="card__title">${p.title}</h3>
        <p class="card__desc">${p.description || ''}</p>
        <div class="card__price">${p.price} ₴ <small>/ кг</small></div>
        <button class="card__order" data-action="order" style="width: 100%; padding: 12px; border-radius: 12px; background: #7BA05B; color: #fff; border: none; font-family: inherit; font-weight: 700; cursor: pointer; transition: background 0.2s, transform 0.2s;">Додати у кошик</button>
      </div>
    </article>
  `).join('');
  observeCards();
  bindCardEvents();
}

// ===== Поява карток при скролі =====
function observeCards() {
  const cards = document.querySelectorAll('.card');
  if (!('IntersectionObserver' in window)) {
    cards.forEach(c => c.classList.add('revealed'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        e.target.classList.add('revealed');
        io.unobserve(e.target);
      }
    });
  }, { threshold: 0.15 });
  cards.forEach(c => io.observe(c));
}

// ===== Події карток (тільки кнопка "Додати у кошик") =====
function bindCardEvents() {
  document.querySelectorAll('.card').forEach(card => {
    const id = card.dataset.id;
    card.querySelector('[data-action="order"]').addEventListener('click', () => {
      Cart.add(id, 1); // Завжди додаємо 1
      updateBadge(true);
      renderCart();
      showToast(`Додано: ${card.querySelector('.card__title').textContent}`);
    });
  });
}

// ===== Кошик UI =====
function updateBadge(bump = false) {
  const badge = $('#cartBadge');
  if (!badge) return;
  badge.textContent = Cart.totalCount();
  if (bump) {
    badge.classList.remove('bump');
    void badge.offsetWidth;
    badge.classList.add('bump');
  }
}

function renderCart() {
  const items = Cart.getItems();
  const body = $('#cartItems');
  if (!body) return;
  const ids = Object.keys(items);

  if (!ids.length) {
    body.innerHTML = '<p class="cart-empty">Кошик порожній 🥺</p>';
    $('#cartTotal').textContent = '0 ₴';
    return;
  }

  let total = 0;
  body.innerHTML = ids.map(id => {
    const p = PRODUCTS.find(x => String(x.id) === String(id));
    if (!p) return '';
    const qty = items[id];
    total += p.price * qty;
    return `
      <div class="cart-item" data-id="${id}">
        <img class="cart-item__img" src="${p.img}" alt="" onerror="this.onerror=null;this.src='${fallbackImg(p.title)}'">
        <div class="cart-item__info">
          <div class="cart-item__name">${p.title}</div>
          <div class="cart-item__price">${fmt(p.price)} / кг</div>
        </div>
        <div class="cart-item__qty">
          <button data-act="minus">−</button>
          <span>${qty}</span>
          <button data-act="plus">+</button>
        </div>
      </div>
    `;
  }).join('');

  $('#cartTotal').textContent = fmt(total);

  body.querySelectorAll('.cart-item').forEach(el => {
    const id = el.dataset.id;
    el.querySelector('[data-act="plus"]').onclick = () => {
      Cart.add(id, 1); updateBadge(true); renderCart();
    };
    el.querySelector('[data-act="minus"]').onclick = () => {
      Cart.setQty(id, Cart.getItems()[id] - 1); updateBadge(); renderCart();
    };
  });
}

// ===== Drawer =====
function openCart() {
  $('#cartDrawer').classList.add('open');
  $('#cartOverlay').classList.add('active');
  $('#cartDrawer').setAttribute('aria-hidden', 'false');
}
function closeCart() {
  $('#cartDrawer').classList.remove('open');
  $('#cartOverlay').classList.remove('active');
  $('#cartDrawer').setAttribute('aria-hidden', 'true');
}

// ===== Toast =====
let toastTimer;
function showToast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ===== Checkout =====
function checkout() {
  const items = Cart.getItems();
  if (!Object.keys(items).length) { showToast('Кошик порожній'); return; }
  document.getElementById('orderModal').classList.add('active');
}

// ===== Кастомна модалка підтвердження =====
function showConfirm(message, onConfirm) {
  const modal = document.getElementById('confirmModal');
  const msgEl = document.getElementById('confirmMessage');
  const yesBtn = document.getElementById('confirmYes');
  const noBtn = document.getElementById('confirmNo');

  msgEl.textContent = message;
  modal.classList.add('active');

  // Очищаємо попередні обробники (щоб не дублювались)
  const newYes = yesBtn.cloneNode(true);
  const newNo = noBtn.cloneNode(true);
  yesBtn.parentNode.replaceChild(newYes, yesBtn);
  noBtn.parentNode.replaceChild(newNo, noBtn);

  newYes.addEventListener('click', () => {
    modal.classList.remove('active');
    onConfirm();
  });

  newNo.addEventListener('click', () => {
    modal.classList.remove('active');
  });

  // Закриття по кліку на фон
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  }, { once: true });
}

// ===== Очищення кошика =====
function clearCart() {
  showConfirm('Ви впевнені, що хочете очистити кошик?', () => {
    Cart.clear();
    updateBadge();
    renderCart();
    showToast('Кошик очищено');
  });
}

// ===== Ініціалізація =====
document.addEventListener('DOMContentLoaded', () => {
  fetchProducts();
  updateBadge();

  // Фільтри категорій
  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentCategory = btn.dataset.cat;
      renderCatalog();
    });
  });

  $('#cartBtn')?.addEventListener('click', openCart);
  $('#cartClose')?.addEventListener('click', closeCart);
  $('#cartOverlay')?.addEventListener('click', closeCart);
  $('#checkoutBtn')?.addEventListener('click', checkout);
  $('#clearCartBtn')?.addEventListener('click', clearCart);
  document.getElementById('orderCancelBtn')?.addEventListener('click', () => {
    document.getElementById('orderModal').classList.remove('active');
  });

  // Відправка форми
  document.getElementById('orderForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('orderError');
    errorEl.textContent = '';

    const phone = document.getElementById('orderPhone').value.trim();
    if (!phone || phone.length < 10) {
      errorEl.textContent = 'Введіть коректний номер телефону';
      return;
    }

    const items = Cart.getItems();
    const itemsArray = Object.entries(items).map(([id, qty]) => {
      const p = PRODUCTS.find(x => String(x.id) === String(id));
      return { id: p.id, title: p.title, qty, price: p.price };
    });
    const total = itemsArray.reduce((s, i) => s + i.price * i.qty, 0);

    const orderData = {
      phone,
      name: document.getElementById('orderName').value.trim(),
      address: document.getElementById('orderAddress').value.trim(),
      comment: document.getElementById('orderComment').value.trim(),
      items: itemsArray,
      total
    };

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderData)
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Помилка сервера');
      }
      
      document.getElementById('orderModal').classList.remove('active');
      Cart.clear();
      updateBadge();
      renderCart();
      showToast('✅ Замовлення прийнято! Ми зв\'яжемося з вами.');
      alert('Дякуємо! Ваше замовлення прийнято. Ми зв\'яжемося з вами для підтвердження.');
    } catch (err) {
      errorEl.textContent = err.message;
    }
  });

  const header = $('#header');
  if (header) {
    window.addEventListener('scroll', () => {
      header.classList.toggle('scrolled', window.scrollY > 10);
    });
  }

  const burger = $('#burger');
  const nav = $('#nav');
  if (burger && nav) {
    burger.addEventListener('click', () => nav.classList.toggle('open'));
    nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => nav.classList.remove('open')));
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCart(); });
});
