"""Build a search index of short item names for a local Spark 0.4 installation."""

import argparse
import json
import re
from pathlib import Path
from xml.etree import ElementTree

from sid_export import num, objects

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
CODES = {'cn': 'zh', 'cz': 'cs', 'ua': 'uk', 'tur': 'tr'}


# Some pickups are only present in the streamed level files. Use their
# short translation keys too, without indexing arbitrary UI strings.
SUPPLIES = frozenset(
    """
    bandage surgical_kit BagOfCoins picklock grindstone_usual rope_usual
    crowbar_usual crowbar_power crowbar_power_old crowbar_power_oldest
    crowbar_mini crowbar_mini_old crowbar_mini_oldest
    lamp_usual lamp_vladiora lamp_yellow lamp_red lamp_white lamp_blue lamp_green lamp_magic
    trap_bear trap_bear_deactivated trap_bear_broken trap_detail trap_usual
    book_ancient book_usual diary_usual diary_blood note_usual note_bloody note_diary_page
    bottle_usual flask_skin water repair_tool oiler_tool alcohol_miruvor alcohol_bottle
    key_bronze key_gold key_mechanics key_metal key_steel key_usual
    handtool_pickaxe handtool_pickaxe_oldest handtool_shovel handtool_shovel_oldest
    bolt_usual bolt_Stupefaction bolt_barbed
""".split()
)


def prefab_keys(root: Path) -> set[str]:
    scripts = {
        k: b[4 : 4 + num(b)].decode('utf8', 'replace')
        for k, t, b in objects(root / 'globalgamemanagers.assets')
        if t == 115
    }
    keys = set()
    for filename in ('sharedassets0.assets', 'sharedassets1.assets'):
        for _, typ, raw in objects(root / filename):
            if typ != 114 or len(raw) < 36:
                continue
            script = scripts.get(num(raw, 20))
            if script not in {
                'Weapon',
                'Shield',
                'Armor',
                'Crossbow',
                'Lamp',
                'Picklock',
                'Crowbar',
                'Trap',
                'TrapDetail',
                'Note',
                'Bolt',
                'Grindstone',
                'RecipeArmor',
            }:
                continue
            # HandItem.ItemName follows the component header in the 0.4 build.
            size = num(raw, 32)
            if 0 < size <= 128 and re.fullmatch(rb'[a-zA-Z0-9_]+', raw[36 : 36 + size]):
                keys.add(raw[36 : 36 + size].decode('ascii'))
    return keys


def item_names(asset: bytes, expected: dict[str, str], live: set[str]) -> dict[str, dict[str, str]]:
    result = {}
    for start in re.finditer(rb'<LocalizedData [^>]*>', asset):
        end = asset.index(b'</LocalizedData>', start.end()) + len(b'</LocalizedData>')
        root = ElementTree.fromstring(asset[start.start() : end])
        code = root.attrib['languageCode']
        locale = CODES.get(code, code)
        if locale in result:
            raise ValueError(f'Duplicate locale {locale}')
        labels = {
            node.attrib['id']: ' '.join(''.join(node.itertext()).split())
            for node in root.findall('Item')
            if node.get('id') in expected or node.get('id') in live
        }
        result[locale] = {key: value for key, value in labels.items() if value}
    if any(result.get('en', {}).get(k) != v for k, v in expected.items()):
        raise ValueError('Check game version and English catalog names')
    return {
        code: {k: v for k, v in names.items() if k in result['en']} for code, names in result.items()
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sharedassets0', type=Path)
    args = parser.parse_args()
    items = json.loads((DATA / 'items.json').read_text())
    expected = {row.get('key', row['id']): row['name'] for group in items.values() for row in group}
    prefills = json.loads((DATA / 'prefills.json').read_text())
    scene_keys = {key for tier in prefills for keys in tier.values() for key in keys if key}
    names = item_names(
        args.sharedassets0.read_bytes(),
        expected,
        prefab_keys(args.sharedassets0.parent) | SUPPLIES | scene_keys,
    )
    output = DATA / 'item-names.json'
    current = json.loads(output.read_text()) if output.exists() else {}
    for locale in sorted({'en', 'ru'} | current.keys() | names.keys()):
        if missing := scene_keys.difference(names.get(locale, {})):
            raise ValueError(f'Missing {locale} names for scene items: {sorted(missing)}')
    for code, labels in sorted(names.items()):
        print(code, len(labels), '/', len(names['en']))
    output.write_text(json.dumps(names, ensure_ascii=False, sort_keys=True, indent=2) + '\n')


if __name__ == '__main__':
    main()
