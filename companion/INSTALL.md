# Dargroth Live

Experimental companion for Spark in the Dark 0.4 (Unity Mono). Tested with simulated data only. The [published ZIP](https://github.com/fadedDexofan/dargroth-atlas/releases/tag/v0.8.0) embeds Atlas 0.8.0. For 0.14.0, [build from source](https://github.com/fadedDexofan/dargroth-atlas/blob/main/CONTRIBUTING.md).

1. Close the game. Install [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3).
2. Copy only `Mods/Dargroth.Live.dll` into the game's `Mods` folder. Replace any older copy.
3. Start the game, load a character and open [the local map](http://127.0.0.1:19747/?lang=en) on the same computer. Use **Share → Open in mod** on the website to import a plan for the same class.

If the map won’t load, check port 19747 and look for `Dargroth` in `MelonLoader/Latest.log`. Other programs on this computer can read the local state. Keep it private. To uninstall, close the game and remove only `Dargroth.Live.dll`.

## Установка

[Готовый мод](https://github.com/fadedDexofan/dargroth-atlas/releases/tag/v0.8.0) содержит карту 0.8.0. Для версии 0.14.0 нужна [сборка из исходников](https://github.com/fadedDexofan/dargroth-atlas/blob/main/CONTRIBUTING.md). Работа в игре пока не проверена.

1. Закрой игру и установи [MelonLoader 0.7.3](https://github.com/LavaGang/MelonLoader/releases/tag/v0.7.3).
2. Скопируй из архива только `Mods/Dargroth.Live.dll` в папку `Mods` игры. При обновлении замени старую DLL.
3. Запусти игру, загрузи героя и открой [локальную карту](http://127.0.0.1:19747/?lang=ru) на том же компьютере. Для переноса плана с сайта выбери **Обмен → Открыть в моде**. Класс героя должен совпадать.

## Диагностика

Сервер слушает только `127.0.0.1:19747`. В главном меню [страница состояния](http://127.0.0.1:19747/state) возвращает `{"live":false}`. После загрузки там видны данные героя. Их могут читать другие локальные приложения. Не публикуй снимок целиком.

Если карта не открывается, проверь порт, наличие одной копии DLL и строки `Dargroth`, `Atlas HTTP`, `Snapshot`, `Journal`, `Progress` в `MelonLoader/Latest.log`.

Для удаления закрой игру и удали только `Dargroth.Live.dll`.
