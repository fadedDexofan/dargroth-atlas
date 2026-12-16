# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "TypeTreeGeneratorAPI==0.0.10"]
# ///
"""Extract authored item keys from the installed 0.4 Mono scenes, without using saves."""

import argparse
import hashlib
import json
import re
import struct
from pathlib import Path
from zipfile import ZipFile

from spark_build import ASSEMBLY as CURRENT_ASSEMBLY

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
ASSEMBLY = '61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad'
HOTFIX_0402 = '892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159'
BUILDS = {ASSEMBLY, HOTFIX_0402, CURRENT_ASSEMBLY}
ASSET = re.compile(r'[a-zA-Z0-9_.-]+[.]assets|level[0-9]+')
GAME = Path.home() / 'Library/Application Support/Steam/steamapps/common/Spark in the Dark/sid.app'
# Zero-based gaps in the original 0.4.0.2 import. Keep the selection stable for replay.
MISSING = [
    {
        181731: (0, 1, 2),
        182488: (0, 1),
        185206: (0, 1),
        185207: (0, 1, 4, 5, 6),
        299653: (0, 1, 2, 3),
        300523: (0,),
    },
    {
        239997: (0, 1, 2),
        241341: (0, 1, 2, 3),
        241723: (0,),
        245197: (0, 1, 2),
        245198: (0, 1, 2, 3, 4),
        324458: (0, 1, 2, 3, 4, 5, 6, 7, 8),
        397217: (0, 1, 2),
        453820: (0, 1, 2),
    },
    {253121: (0,), 347583: (0, 1), 347584: (0, 1), 347585: (0, 1), 347586: (0, 1), 347587: (0, 1)},
    {},
]
# HandItem and all subclasses in the two audited assemblies.
HAND_ITEMS = set(
    """HandItem Armor ArmorElement Artifact Bandage Bolt Book Bottle Candy Coin CreatureInside
Crossbow Crowbar Diary Grindstone Key KnowledgeBook Lamp Note Oiler Picklock Recipe RecipeArmor
RecipeWeapon RepairKit Ring Rope Shield SurgicalKit Talisman Trap TrapDetail Weapon YargeeSkull""".split()
)


def index_build(folder):
    builds = set()
    for tier in range(1, 5):
        with ZipFile(folder / f'tier-{tier}-index.zip') as archive:
            builds.add(json.loads(archive.read('report.json'))['assembly'])
    if len(builds) != 1 or not builds <= BUILDS:
        raise ValueError('Use four scene indices from the same audited Mono build.')
    return builds.pop()


def components(obj):
    for entry in obj.parse_as_object().m_Component:
        ref = entry.component
        if ref.m_PathID and ref.type.name == 'MonoBehaviour':
            yield ref.deref()


def item_record(obj):
    if obj.type.name != 'GameObject':
        raise ValueError('Expected a GameObject in Container.Prefabs')
    matches = []
    for component in components(obj):
        script = component.parse_monobehaviour_head().m_Script.deref_parse_as_object()
        if (
            script.m_AssemblyName.removesuffix('.dll') != 'Assembly-CSharp'
            or script.m_Namespace != 'HandItems'
            or script.m_ClassName not in HAND_ITEMS
        ):
            continue
        # ItemName is the first serialized HandItem field. Skip the aligned
        # MonoBehaviour name without decoding unrelated subclass fields.
        raw = component.get_raw_data()
        if len(raw) < 32:
            raise ValueError('Missing MonoBehaviour name')
        start = 32 + ((struct.unpack_from('<I', raw, 28)[0] + 3) & ~3)
        if start + 4 > len(raw):
            raise ValueError('Missing HandItem.ItemName')
        size = struct.unpack_from('<I', raw, start)[0]
        if size > 256 or start + 4 + size > len(raw):
            raise ValueError('Invalid HandItem.ItemName length')
        key = raw[start + 4 : start + 4 + size].decode('utf-8')
        matches.append((script.m_ClassName, key or None))
    return matches[0] if len(matches) == 1 else (None, None)


def item_key(obj, known):
    _, key = item_record(obj)
    return key if key in known else None


def external_file(scene, file_id):
    # File IDs are one-based offsets into this scene's external table.
    if not 1 <= file_id <= len(scene.externals):
        raise ValueError('Invalid external prefab file ID')
    name = Path(scene.externals[file_id - 1].path.replace('\\', '/')).name
    if not ASSET.fullmatch(name):
        raise ValueError('Unexpected external prefab file')
    return name


def authored(fields, resolve):
    refs = fields.get('Prefabs')
    if not isinstance(refs, list):
        raise ValueError('Missing serialized Container.Prefabs')
    # No authored entries does not prove the container will be empty at runtime.
    if not refs:
        return []
    entries = []
    for ref in refs:
        if not isinstance(ref, dict) or not ref.get('m_PathID'):
            return None
        entry = resolve(ref)
        if not entry:
            return None
        entries.append(entry)
    return entries


def references(raw):
    # Spark 0.4 Mono, Unity v22. Prefabs is the first array after the component
    # header and flags. Each Unity reference is scoped to this serialized scene.
    if len(raw) < 40:
        raise ValueError('Missing Container.Prefabs')
    count = struct.unpack_from('<I', raw, 36)[0]
    end = 40 + count * 12
    if end > len(raw):
        raise ValueError('Truncated Container.Prefabs')
    refs = list(struct.iter_unpack('<iq', raw[40:end]))
    if any(file < 0 or path == 0 for file, path in refs):
        raise ValueError('Invalid prefab reference')
    return refs


def missing_items(root, tier, targets):
    if not targets:
        return []
    import UnityPy

    env = UnityPy.Environment()
    env.path = str(root)
    scene = env.load_file(str(root / f'level{tier + 1}'))
    files = {}
    records = {}
    result = []
    for tid, indices in targets.items():
        obj, parts = box_components(scene, tid)
        raw = parts['Container'].get_raw_data()
        if struct.unpack_from('<iq', raw) != (0, obj.path_id):
            raise ValueError(f'Invalid Container owner at {tid}')
        refs = references(raw)
        for index in indices:
            file_id, path = refs[index]
            name = external_file(scene, file_id)
            # Load the exact named dependency, never a suffix match.
            if name not in files:
                source = root / name
                if not source.is_file():
                    raise FileNotFoundError(name)
                files[name] = env.load_file(str(source))
            if (name, path) not in records:
                records[name, path] = item_record(files[name].objects[path])
            result.append([tid, index, file_id, path, name, *records[name, path]])
    print(f'Tier {tier}: {len(result)} slots, {len(records)} distinct prefab references')
    return result


def box_components(scene, tid):
    transform = scene.objects[tid]
    if transform.type.name != 'Transform':
        raise ValueError(f'Unexpected transform for {tid}')
    obj = transform.parse_as_object().m_GameObject.deref()
    parts = {}
    for part in components(obj):
        script = part.parse_monobehaviour_head().m_Script.deref_parse_as_object()
        parts[script.m_ClassName] = part
    if 'Container' not in parts or 'BoxAction' not in parts:
        raise ValueError(f'Unexpected component set for {tid}')
    return obj, parts


def tier_items(root, tier, rows, known, generator):
    import UnityPy
    from UnityPy.classes.PPtr import PPtr

    env = UnityPy.Environment()
    env.path = str(root)
    env.typetree_generator = generator
    scene = env.load_file(str(root / f'level{tier + 1}'))
    result = {}
    unidentified = 0
    for row in rows:
        if row[0] != 7:
            continue
        _, parts = box_components(scene, row[9])

        def resolve(ref):
            pointer = PPtr(assetsfile=scene, m_FileID=ref['m_FileID'], m_PathID=ref['m_PathID'])
            # Preserve valid pointers even if the item has no unique, known name.
            return [ref['m_FileID'], ref['m_PathID'], item_key(pointer.deref(), known)]

        slots = authored(parts['Container'].read_typetree(), resolve)
        if slots is None:
            raise ValueError(f'Invalid Container.Prefabs reference at {row[9]}')
        if slots:
            result[row[9]] = slots
            unidentified += sum(key is None for _, _, key in slots)
    print(f'Tier {tier}: {len(result)} authored lists, {unidentified} unidentified entries')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', default=GAME, type=Path, help='Game data folder or macOS .app')
    parser.add_argument('--out', type=Path, help='Private JSON output')
    parser.add_argument(
        '--missing',
        action='store_true',
        help='Replay the 59 slots missing from the original 0.4.0.2 import',
    )
    args = parser.parse_args()
    if args.out is None:
        if not args.missing:
            parser.error('Use --out for the private prefills.json beside the tier ZIPs')
        args.out = Path.home() / 'Desktop/Atlas-missing.json'
    if (DATA / 'prefills.json').resolve() == args.out.resolve():
        parser.error('Keep the private export separate from the public catalog.')
    root = args.data.expanduser().resolve()
    if (root / 'Contents/Resources/Data').is_dir():
        root = root / 'Contents/Resources/Data'
    dll = root / 'Managed/Assembly-CSharp.dll'
    assembly = hashlib.sha256(dll.read_bytes()).hexdigest() if dll.is_file() else None
    if assembly not in BUILDS:
        parser.error('Expected the audited Spark 0.4 Mono assembly. No catalog was written.')
    if args.missing:
        if assembly != HOTFIX_0402:
            parser.error('--missing requires Spark 0.4.0.2')
        tiers = [missing_items(root, i, targets) for i, targets in enumerate(MISSING, 1)]
        save(args.out, {'assembly': assembly, 'missing': tiers})
        return
    from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

    # Version string in the v22 serialized file metadata, as checked by sid_export.
    with (root / 'level2').open('rb') as f:
        f.seek(48)
        version = f.read(64).split(b'\0', 1)[0].decode('ascii')
    generator = TypeTreeGenerator(version)
    generator.load_local_dll_folder(str(root / 'Managed'))
    places = json.loads((DATA / 'places.json').read_text())['poi']
    known = json.loads((DATA / 'item-names.json').read_text())['en']
    catalog = [tier_items(root, i, rows, known, generator) for i, rows in enumerate(places, 1)]
    if not any(key for tier in catalog for slots in tier.values() for _, _, key in slots):
        parser.error('No authored item lists resolved. Existing catalog retained.')
    save(args.out, {'assembly': assembly, 'tiers': catalog})


def save(output, export):
    tmp = output.with_suffix('.json.partial')
    tmp.write_text(json.dumps(export, separators=(',', ':')) + '\n')
    tmp.replace(output)
    print(f'Private report saved to {output}')


if __name__ == '__main__':
    main()
