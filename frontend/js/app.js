// ===== Утиліти =====
const $ = (sel) => document.querySelector(sel);
const fmt = (n) => `${n} ₴`;
const fallbackImg = (title) => `https://placehold.co/400x300/FFF1E4/E8734A?text=${encodeURIComponent(title)}`;

// Глобальний масив товарів
let PRODUCTS = [];
let currentCategory = 'all';


const STATUS_META = {
  in_stock: { label: 'В наявності', icon: '✅', class: 'in-stock' },
  pre_order: { label: 'Під замовлення', icon: '⏳', class: 'pre-order' }
};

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

function renderCatalog() {
	const grid = $('#catalogGrid');
	const inStockSection = $('#inStockSection');
	const inStockGrid = $('#inStockGrid');
	if (!grid) return;

	// Розділяємо товари
	const allFiltered = currentCategory === 'all'
	? PRODUCTS
	: PRODUCTS.filter(p => p.category === currentCategory);

	const inStockProducts = allFiltered.filter(p => p.status === 'in_stock');
	const preOrderProducts = allFiltered.filter(p => p.status === 'pre_order');

	// Секція "В наявності"
	if (inStockSection && inStockGrid) {
		if (inStockProducts.length > 0) {
			inStockSection.style.display = 'block';
			inStockGrid.innerHTML = inStockProducts.map((p, i) => renderCardHTML(p, i)).join('');
		} else {
			inStockSection.style.display = 'none';
		}
	}

	// Основний каталог (всі товари, включно з in_stock — дублювання)
	if (allFiltered.length === 0) {
		grid.innerHTML = '<p style="text-align:center; grid-column: 1/-1; color: #7A6A5D; padding: 40px;">У цій категорії поки що немає товарів 🥺</p>';
		return;
	}

	grid.innerHTML = allFiltered.map((p, i) => renderCardHTML(p, i)).join('');
	observeCards();
	bindCardEvents();
}

function renderCardHTML(p, i) {
	const meta = STATUS_META[p.status] || STATUS_META.in_stock;
	const promoBadge = p.is_promo ? '<span class="promo-badge">🔥 Акція</span>' : '';
	return `
	<article class="card" data-id="${p.id}" style="transition-delay:${i * 60}ms">
	<div class="card__img-wrap">
	${promoBadge}
	<img class="card__img"
	src="${p.img}" alt="${p.title}"
	loading="lazy"
	onerror="this.onerror=null;this.src='${fallbackImg(p.title)}'">
	</div>
	<div class="card__body">
	<div class="card__status ${meta.class}">${meta.icon} ${meta.label}</div>
	<h3 class="card__title">${p.title}</h3>
	<p class="card__desc">${p.description || ''}</p>
	<div class="card__price">${p.price} ₴ <small>/ кг</small></div>
	<button class="card__order" data-action="order" style="width: 100%; padding: 12px; border-radius: 12px; background: #7BA05B; color: #fff; border: none; font-family: inherit; font-weight: 700; cursor: pointer; transition: background 0.2s, transform 0.2s;">Додати у кошик</button>
	</div>
	</article>
	`;
}

// ===== Поява карток при скролі =====
function observeCards() {
	const cards = document.querySelectorAll('.card:not(.revealed)');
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
		const btn = card.querySelector('[data-action="order"]');
		if (!btn) return;
		btn.addEventListener('click', () => {
			Cart.add(id, 0.5);
			updateBadge(true);
			renderCart();
			showToast(`Додано: ${card.querySelector('.card__title').textContent} (0.5 кг)`);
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
          <span>${qty} кг</span>
          <button data-act="plus">+</button>
        </div>
      </div>
    `;
  }).join('');

  $('#cartTotal').textContent = fmt(total);
  body.querySelectorAll('.cart-item').forEach(el => {
    const id = el.dataset.id;
    el.querySelector('[data-act="plus"]').onclick = () => {
      Cart.add(id, 0.5); updateBadge(true); renderCart();
    };
    el.querySelector('[data-act="minus"]').onclick = () => {
      Cart.setQty(id, Cart.getItems()[id] - 0.5); updateBadge(); renderCart();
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
  onDeliveryChange();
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

// ===== Логіка доставки =====
function isDeliveryDay() {
  const day = new Date().getDay();
  return day === 0 || day === 3; // 0 = неділя, 3 = середа
}

function onDeliveryChange() {
  const type = document.querySelector('input[name="deliveryType"]:checked').value;
  const warning = document.getElementById('deliveryWarning');
  const fields = document.getElementById('deliveryFields');
  if (!warning || !fields) return;

  // Отримуємо кошик
  const cartItems = Cart.getItems();
  const itemIds = Object.keys(cartItems);

  // Перевіряємо, чи є товари "під замовлення"
  const hasPreOrder = itemIds.some(id => {
    const p = PRODUCTS.find(x => String(x.id) === String(id));
    return p && p.status === 'pre_order';
  });

  // Перевіряємо, чи всі товари — млинці або голубці
  let hasOnlyPancakes = true;
  if (itemIds.length === 0) {
    hasOnlyPancakes = false;
  } else {
    for (const id of itemIds) {
      const p = PRODUCTS.find(x => String(x.id) === String(id));
      if (!p) continue;
      const name = (p.title || '').toLowerCase();
      if (!name.includes('млин') && !name.includes('голуб')) {
        hasOnlyPancakes = false;
        break;
      }
    }
  }

  if (type === 'pickup') {
    if (hasPreOrder) {
      warning.innerHTML = `
      ⚠️ <b>Увага!</b><br>
      Деякі товари — «під замовлення». Їх виготовлення займе 2-3 дні.<br>
      Ви згодні зачекати і забрати самовивозом після виготовлення?<br>
      <button class="btn-yes" onclick="confirmPickupWithPreOrder()">Так, я згоден</button>
      <button class="btn-no" onclick="switchToDelivery()">Ні, інший спосіб</button>
      `;
      warning.style.display = 'block';
    } else {
      warning.style.display = 'none';
    }
    fields.innerHTML = '<p>📍 <b>Самовивіз:</b> с. Катеринівка, вул. Східна, 16</p>';
  } else if (type === 'city') {
    if (!isDeliveryDay()) {
      const today = new Date();
      let nextDelivery = new Date(today);
      const day = today.getDay();
      let daysUntil = 0;
      if (day === 0) daysUntil = 0;
      else if (day === 3) daysUntil = 0;
      else if (day < 3) daysUntil = 3 - day;
      else daysUntil = 7 - day;
      nextDelivery.setDate(today.getDate() + daysUntil);

      const dayNames = ['неділю', 'понеділок', 'вівторок', 'середу', 'четвер', 'п\'ятницю', 'суботу'];
      const monthNames = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
      const nextDayName = dayNames[nextDelivery.getDay()];
      const nextDate = `${nextDelivery.getDate()} ${monthNames[nextDelivery.getMonth()]}`;

      warning.innerHTML = `
      ⚠️ <b>Зверніть увагу!</b><br>
      Доставка по місту здійснюється тільки в <b>середу та неділю</b>.<br>
      Найближча доставка — <b>${nextDayName}, ${nextDate}</b>.<br><br>
      <button class="btn-yes" onclick="confirmCityDelivery()">Так, оформити</button>
      <button class="btn-no" onclick="switchToPickup()">Ні, самовивіз</button>
      `;
      warning.style.display = 'block';
    } else {
      warning.style.display = 'none';
    }
    fields.innerHTML = '<input type="text" id="deliveryAddress" placeholder="Адреса доставки" style="width:100%; padding:12px; border:1px solid #e0d0c0; border-radius:8px; font-family:inherit;">';
  } else if (type === 'np') {
    if (!hasOnlyPancakes) {
      warning.innerHTML = `
      ⚠️ <b>Увага!</b><br>
      Новою Поштою можна відправити тільки млинці та голубці.<br>
      <button class="btn-yes" onclick="removeNonPancakes()">Прибрати інше</button>
      <button class="btn-no" onclick="switchToPickup()">Ні, інший спосіб</button>
      `;
      warning.style.display = 'block';
    } else {
      warning.style.display = 'none';
    }
    fields.innerHTML = `
    <input type="text" id="npCity" placeholder="Місто" style="width:100%; padding:12px; border:1px solid #e0d0c0; border-radius:8px; font-family:inherit; margin-bottom:8px;">
    <input type="text" id="npWarehouse" placeholder="Відділення" style="width:100%; padding:12px; border:1px solid #e0d0c0; border-radius:8px; font-family:inherit;">
    `;
  }
}

function confirmPickupWithPreOrder() {
  const w = document.getElementById('deliveryWarning');
  if (w) w.innerHTML = '✅ Ви обрали самовивіз після виготовлення (2-3 дні).';
}

function confirmCityDelivery() {
  const w = document.getElementById('deliveryWarning');
  if (w) w.innerHTML = '✅ Ви обрали доставку на середу.';
}

function switchToDelivery() {
  const radio = document.querySelector('input[name="deliveryType"][value="city"]');
  if (radio) { radio.checked = true; onDeliveryChange(); }
}

function switchToPickup() {
  const radio = document.querySelector('input[name="deliveryType"][value="pickup"]');
  if (radio) { radio.checked = true; onDeliveryChange(); }
}

function removeNonPancakes() {
  const items = Cart.getItems();
  Object.keys(items).forEach(id => {
    const p = PRODUCTS.find(x => String(x.id) === String(id));
    const name = (p?.title || '').toLowerCase();
    if (!name.includes('млинець') && !name.includes('млинці') && !name.includes('голубець') && !name.includes('голубці')) {
      Cart.remove(id);
    }
  });
  updateBadge();
  renderCart();
  onDeliveryChange();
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



    // Отримуємо спосіб доставки
    const deliveryType = document.querySelector('input[name="deliveryType"]:checked')?.value || 'pickup';
    let deliveryText = '';
    if (deliveryType === 'pickup') {
      deliveryText = 'Самовивіз (с. Катеринівка, вул. Східна, 16)';
    } else if (deliveryType === 'city') {
      const addr = document.getElementById('deliveryAddress')?.value.trim() || '—';
      deliveryText = `Доставка по місту: ${addr}`;
    } else if (deliveryType === 'np') {
      const city = document.getElementById('npCity')?.value.trim() || '—';
      const warehouse = document.getElementById('npWarehouse')?.value.trim() || '—';
      deliveryText = `Нова Пошта: ${city}, ${warehouse}`;
    }
    if (deliveryType === 'city' && !document.getElementById('deliveryAddress')?.value.trim()) {
      return alert('Вкажіть адресу доставки');
    }
    if (deliveryType === 'np' && (!document.getElementById('npCity')?.value.trim() || !document.getElementById('npWarehouse')?.value.trim())) {
      return alert('Вкажіть місто та відділення Нової Пошти');
    }
    const orderData = {
      phone,
      name: document.getElementById('orderName').value.trim(),
                                                                                        address: deliveryText,  // <-- ОСЬ ТУТ передаємо текст доставки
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
