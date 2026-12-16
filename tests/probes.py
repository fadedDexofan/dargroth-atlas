"""Share the benchmark TypeScript loader when running tests as individual scripts."""

import sys
from pathlib import Path

from playwright.sync_api import Page

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bench'))
from browser_scripts import script as script


def expect_live_hero(page: Page, hero: int) -> None:
    page.evaluate(script('tests/session-probes.ts', 'waitForLiveHero'), hero)
