# Разработка Dargroth Atlas

Запусти `python3 start.py` из корня проекта. Для сайта не нужны npm-зависимости. GitHub Pages публикует папку `docs` из ветки `main`. Проверяй ссылки и под адресом проекта, и в корне локального сервера.

## Структура

- `docs/index.html` содержит разметку. В `docs/styles/` лежат стили карты, трекера и каталога.
- `docs/src/main.js` запускает интерфейс. `catalog.js` читает данные версии 0.4. В `ui.js` находятся общее состояние и элементы страницы.
- `map.js`, `markers.js`, `gestures.js`, `route.js` и `relief.js` отвечают за карту, её слои и маршрут.
- `planner.js`, `tracker.js`, `sharing.js`, `storage.js`, `library.js` и `live.js` отвечают за планы, прогресс и интеграцию.
- `docs/data/v0.4/` хранит геометрию и дополнительные срезы четырёх ярусов, места, маршруты, героев и коллекции. У этапов есть уникальный ID в поле 6. Массив routeOrder сохраняет исходную нумерацию v1 для совместимости с планами и отметками. При изменении числа шагов понадобится миграция.
- `lab.js`, `mechanics.js` и `config.js` отвечают за сравнение, справочник и расчёт. В `profiles.js` находятся проверка входных данных, личные копии и именованные билды. В `language.js` и `en.json` находится английская локализация.
- `docs/sw.js` кэширует перечисленные статические ресурсы. При добавлении файла обнови перечень. Для новой несовместимой схемы данных обнови версию каталога и ключ кэша.
- `companion/` содержит C# для Unity Mono и MelonLoader. Сборка включает те же модули и данные, что используются на сайте. После обновления фронтенда пересобери DLL для пользователей Live.
- [Инструкция игрока](GUIDE.md) · [Следующие задачи](ROADMAP.md) · [Экспорт с Mac](tools/README.md).

## Проверки

```sh
node --test tests/*.test.mjs
uv run --with playwright==1.62.0 python -m playwright install chromium firefox webkit
for browser in chromium firefox webkit
do
    BROWSER="$browser" uv run --with playwright==1.62.0 python tests/smoke.py || exit 1
done
```

Тест открывает сайт под префиксом /spark-atlas/, проверяет все классы, поиск, каталог, четыре яруса, офлайн-перезагрузку и передачу плана в чистый мобильный профиль. Дополнительно проверяются режим уменьшения спойлеров и восстановление копии в английском интерфейсе. В .github/workflows/check.yml заданы тесты на push и pull request. Для собственного Chromium можно задать переменную окружения CHROMIUM.

## Сборка мода

На машине с .NET SDK замени путь к Managed на свой.

```sh
dotnet build companion/Dargroth.Live.csproj -c Release -p:GameManaged="/path/to/sid.app/Contents/Resources/Data/Managed"
```

Для сборки ZIP с инструкцией и контрольной суммой используй `python3 tools/package_live.py --managed "/path/to/sid.app/Contents/Resources/Data/Managed"`. Готовый архив появится в dist/. При наличии собранной DLL можно передать `--dll` с путём к ней вместо `--managed`.

Скопируй только Dargroth.Live.dll из companion/bin/Release/net472 в Mods. Пакет рассчитан на MelonLoader 0.7.3. Файлы игры и Cartography здесь не поставляются. Не добавляй к публичному репозиторию дампы сцен, сторонние DLL, пользовательские сохранения и логи.
