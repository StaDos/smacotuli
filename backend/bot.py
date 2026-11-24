import os
import html
import logging
from dotenv import load_dotenv
from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart
from aiogram.types import InlineKeyboardMarkup, InlineKeyboardButton, WebAppInfo
from aiogram.enums import ParseMode
from aiogram.client.default import DefaultBotProperties

# Завантажуємо змінні з .env
load_dotenv()

BOT_TOKEN = os.getenv("BOT_TOKEN")
ADMIN_CHAT_ID = os.getenv("ADMIN_CHAT_ID")
WEBAPP_URL = os.getenv("WEBAPP_URL", "http://127.0.0.1:8000")

if not BOT_TOKEN:
    raise ValueError("BOT_TOKEN не знайдено в .env")
if not ADMIN_CHAT_ID:
    raise ValueError("ADMIN_CHAT_ID не знайдено в .env")

# Ініціалізація
bot = Bot(
    token=BOT_TOKEN,
    default=DefaultBotProperties(parse_mode=ParseMode.HTML)
)
dp = Dispatcher()

# Логування
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ========== ХЕНДЛЕРИ ==========

@dp.message(CommandStart())
async def cmd_start(message: types.Message):
    """Вітальне повідомлення з кнопкою на вітрину"""
    user_name = html.escape(message.from_user.first_name or "друже")
    
    # Кнопка-вебапп для відкриття вітрини всередині Telegram
    keyboard = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(
            text="🥟 Відкрити вітрину", 
            web_app=WebAppInfo(url=WEBAPP_URL)
        )],
        [InlineKeyboardButton(text="📞 Зв'язатися з нами", callback_data="contact")]
    ])
    
    text = (
        f"👋 Вітаємо, <b>{user_name}</b>!\n\n"
        "Ви завітали до <b>«Еники Беники»</b> — сімейної справи, "
        "де ми ліпимо домашні напівфабрикати вручну, з любов'ю та "
        "тільки зі свіжих продуктів.\n\n"
        "🥟 <b>Що на вас чекає:</b>\n"
        "• Пельмені та вареники ручної ліпки\n"
        "• Соковиті котлети та голубці\n"
        "• Ніжні млинці та сирники\n\n"
        "🚚 <b>Доставка:</b> власними силами по місту раз на день.\n"
        "🕘 <b>Графік:</b> 9:00 – 20:00\n\n"
        "Натисніть кнопку нижче, щоб перейти до вітрини 👇"
    )
    
    await message.answer(text, reply_markup=keyboard)


@dp.callback_query(lambda c: c.data == "contact")
async def callback_contact(callback: types.CallbackQuery):
    """Обробка кнопки 'Зв'язатися з нами'"""
    text = (
        "📞 <b>Наші контакти:</b>\n\n"
        "Телефон: <a href='tel:+380665720125'>066 572 01 25</a>\n"
        "Telegram: @irka5152\n"
        "Графік: 9:00 – 20:00\n\n"
        "Ми завжди раді відповісти на ваші запитання! 💛"
    )
    await callback.message.answer(text)
    await callback.answer()


@dp.message()
async def handle_any_message(message: types.Message):
    """Якщо користувач пише щось інше — ввічливо направляємо"""
    await message.answer(
        "Я поки що вмію тільки відкривати вітрину 🥟\n"
        "Натисніть /start, щоб почати."
    )


# ========== ВІДПРАВКА ЗАМОВЛЕННЯ ВЛАСНИКУ ==========

async def send_order_to_admin(order_data: dict):
    """
    Відправляє замовлення власнику в Telegram.
    Викликається з FastAPI при створенні замовлення.
    """
    try:
        # Формуємо текст замовлення
        lines = [
            f"🔔 <b>Нове замовлення #{order_data.get('order_id', '?')}</b>",
            "",
            f"📞 <b>Телефон:</b> {html.escape(order_data.get('phone', '—'))}",
        ]
        
        if order_data.get('name'):
            lines.append(f"👤 <b>Ім'я:</b> {html.escape(order_data['name'])}")
        if order_data.get('address'):
            lines.append(f"📍 <b>Адреса:</b> {html.escape(order_data['address'])}")
        if order_data.get('comment'):
            lines.append(f"💬 <b>Коментар:</b> {html.escape(order_data['comment'])}")
        
        lines.append("")
        lines.append("🛒 <b>Товари:</b>")
        
        for item in order_data.get('items', []):
            title = html.escape(str(item.get('title', '—')))
            qty = item.get('qty', 0)
            price = item.get('price', 0)
            total_item = qty * price
            lines.append(f"• {title} — {qty} кг × {price} ₴ = {total_item} ₴")
        
        lines.append("")
        lines.append(f"💰 <b>Разом:</b> {order_data.get('total', 0)} ₴")
        
        text = "\n".join(lines)
        
        await bot.send_message(
            chat_id=ADMIN_CHAT_ID,
            text=text,
            parse_mode=ParseMode.HTML
        )
        logger.info(f"Замовлення #{order_data.get('order_id')} відправлено адміну")
    except Exception as e:
        logger.error(f"Помилка відправки замовлення адміну: {e}")


# ========== ЗАПУСК (для тестування окремо) ==========

async def main():
    """Запуск бота окремо (для тестування)"""
    logger.info("Бот запущено (окремий режим)")
    await dp.start_polling(bot)


if __name__ == "__main__":
    import asyncio
    asyncio.run(main())
