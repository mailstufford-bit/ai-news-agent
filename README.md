# AI News Intelligence Agent

Агент для Google Sheets, який тричі на добу збирає новини розвитку ШІ, аналізує їх у контексті попередніх випусків і надсилає стислий аналітичний звіт електронною поштою.

## Що реалізовано

- RSS-збір із провідних джерел: Google AI, OpenAI, Anthropic, DeepMind, MIT Technology Review, TechCrunch AI, VentureBeat AI та Hugging Face.
- Дедуплікація новин за URL і збереження історії в таблиці.
- LLM-аналіз: короткий огляд, оцінка важливості, зв'язок із минулими новинами, сигнали розвитку і висновок.
- Таблиці `News`, `Analysis`, `Metrics`, автоматичний графік трендів.
- HTML-лист із посиланнями, таблицями і графіком.
- Три запуски на добу через Apps Script time-driven triggers.

## Запуск

1. Створіть Google Sheet і відкрийте `Extensions > Apps Script`.
2. Скопіюйте `apps-script/Code.gs` і `apps-script/appsscript.json` у проєкт Apps Script.
3. У `Project Settings > Script properties` додайте:
   - `RECIPIENT_EMAIL` — адреса отримувача.
   - `DEEPSEEK_API_KEY` — ключ провайдера DeepSeek/OpenRouter.
   - `DEEPSEEK_MODEL` — необов'язково, за замовчуванням `deepseek/deepseek-v4-flash:free`.
   - `DEEPSEEK_BASE_URL` — необов'язково, за замовчуванням `https://openrouter.ai/api/v1`.
   - `TIMEZONE` — необов'язково, за замовчуванням `Europe/Kyiv`.
4. Запустіть функцію `setup` один раз і надайте дозволи.
5. Запустіть `runAgent` вручну для перевірки.

`setup` створює аркуші, три тригери приблизно на 08:00, 14:00 і 20:00 та базові заголовки. Google Apps Script може запускати тригер у межах годинного вікна, що є штатним обмеженням платформи.

## Налаштування джерел

Масив `SOURCES` у `Code.gs` можна змінити. Джерела мають бути RSS/Atom-стрічками. Для production бажано додати платний новинний API як окремий адаптер, якщо потрібне повне покриття медіа.

## Важливі обмеження

- Аналіз залежить від якості RSS-анотацій і доступності повного тексту; агент не обходить paywall.
- Доступність free-маршруту, ліміти та стабільність моделі залежать від провайдера OpenRouter; за потреби можна вказати інший OpenAI-сумісний endpoint.
- Не зберігайте API-ключ у коді або таблиці.

## Локальна перевірка

```text
python -m unittest discover -s tests
```
