# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "numpy>=1.26,<3", "Pillow>=10", "TypeTreeGeneratorAPI==0.0.10"]
# ///
"""Local map, icon and guide export for Spark in the Dark 0.4.0.2 Mono. No network or game writes."""

import argparse
import collections
import gc
import gzip
import hashlib
import io
import json
import math
import re
import struct
import sys
from contextlib import ExitStack
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

import numpy as np
import UnityPy
from UnityPy.enums import ClassIDType
from UnityPy.helpers.MeshHelper import MeshHandler
from UnityPy.helpers.Tpk import get_typetree_node
from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

GAME = Path.home() / 'Library/Application Support/Steam/steamapps/common/Spark in the Dark/sid.app'
ASSEMBLY = '892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159'
ORIGINS = [
    [-229.500015, 24.5],
    [-7.133334, 286.199982],
    [109.76667, -11.066668],
    [87.366669, -332.716675],
]
TIERS = tuple(f'level{i}' for i in range(2, 6))
LIMIT = 24 * 1024**2
ITEMS = set(
    """HandItem Armor ArmorElement Artifact Bandage Bolt Book Bottle Candy Coin CreatureInside
Crossbow Crowbar Diary Grindstone Key KnowledgeBook Lamp Note Oiler Picklock Recipe RecipeArmor
RecipeWeapon RepairKit Ring Rope Shield SurgicalKit Talisman Trap TrapDetail Weapon YargeeSkull""".split()
)
# Keep this script usable without a checkout. Tests compare the allowlists with the published guides.
GUIDE_ITEMS = set(
    """BagOfCoins Draghian_axe Draghian_dagger Old_Draghian_axe Old_Draghian_dagger Rusty_Draghian_axe
Rusty_Draghian_dagger Sith_Knife02_564ATL Sith_Knife02_564ATL_old Sith_Knife02_564ATL_oldest
Spear_536ATL alcohol_bottle alcohol_miruvor amulet_darkness_resistance ancient_axe_2hand
ancient_axe_2hand_old ancient_axe_2hand_oldest ancient_crossbow ancient_crossbow_old
ancient_crossbow_oldest ancient_hammer ancient_hammer_2hand ancient_hammer_2hand_old
ancient_hammer_2hand_oldest ancient_hammer_old ancient_hammer_oldest ancient_shield_heavy
ancient_shield_light ancient_shield_medium ancient_shield_old ancient_shield_oldest
ancient_shield_rusty_oldest ancient_sword ancient_sword_old ancient_sword_oldest
armor_improvement_scheme axe_ShadowCleaver axe_ShadowCleaver_old axe_ShadowCleaver_oldest
bandage bolt_Stupefaction bolt_barbed bolt_usual bone_axe bone_sharpen book_ancient book_usual
bottle_usual broken_sword crowbar_mini crowbar_mini_old crowbar_mini_oldest crowbar_power
crowbar_power_old crowbar_power_oldest crowbar_usual diary_blood diary_usual eastern_dagger
eastern_island_dagger eastern_island_sword_1hand eastern_island_sword_2hand flask_skin
forest_scout_dagger ghost_lantern grindstone_usual hammer_northern_rocks handtool_pickaxe
handtool_pickaxe_oldest handtool_shovel handtool_shovel_oldest item_coin justice_sword
justice_sword_old justice_sword_oldest key_bronze key_gold key_mechanics key_metal key_steel
key_usual lamp_blue lamp_green lamp_magic lamp_red lamp_usual lamp_vladiora lamp_white
lamp_yellow legendary_axe legendary_axe_2 legendary_crossbow legendary_dagger legendary_dagger_2
legendary_hammer legendary_hammer_2 legendary_sword legendary_sword_2 long_sword long_sword_old
long_sword_oldest note_bloody note_diary_page note_usual oiler_tool old_axe old_dagger
old_hammer old_knife old_sword old_twohand_axe old_twohand_hammer old_twohand_sword picklock
powerful_bone repair_tool rope_usual rusty_axe rusty_dagger rusty_hammer rusty_knife rusty_sword
rusty_twohand_axe rusty_twohand_hammer rusty_twohand_sword shield_emperor_guard sith_ancient_axe
sith_ancient_axe_old sith_ancient_axe_oldest sith_dagger_bronze sith_dagger_steel
sith_old_dagger sith_rusty_dagger skull_on_bone steel_axe steel_dagger steel_sword
steel_sword_old surgical_kit trap_bear trap_bear_broken trap_bear_deactivated trap_detail
trap_usual water weapon_Hammer_1hand_534ATL weapon_Tesak_540ATL weapon_axe_501ATL
weapon_axe_527ATL weapon_crossbow_502ATL weapon_crossbow_502ATL_old
weapon_crossbow_502ATL_oldest weapon_crossbow_544ATL weapon_crossbow_544ATL_old
weapon_crossbow_544ATL_oldest weapon_crossbow_545ATL weapon_crossbow_545ATL_old
weapon_crossbow_545ATL_oldest weapon_hammer_503ATL weapon_knife_504ATL weapon_knife_533ATL
weapon_knife_533ATL_old weapon_knife_533ATL_oldest weapon_powerful_morroch_cleaver
weapon_shield_505ATL weapon_shield_505ATL_old weapon_shield_505ATL_oldest weapon_shield_507ATL
weapon_shield_507ATL_old weapon_shield_507ATL_oldest weapon_shield_531ATL
weapon_shield_531ATL_old weapon_shield_531ATL_oldest weapon_shield_532ATL
weapon_shield_532ATL_old weapon_shield_532ATL_oldest weapon_sword_508ATL weapon_sword_508ATL_old
weapon_sword_508ATL_oldest weapon_sword_528ATL weapon_sword_528ATL_old
weapon_sword_528ATL_oldest weapon_sword_537ATL""".split()
)
# These sets check existing group links. Never substitute a controller default for a missing key.
CONTROLLERS = {
    'CorpseController': {'creature_corpse_alive'},
    'CortController': {'creature_cort'},
    'CruelController': {'creature_crael'},
    'GrueController': {'creature_grue'},
    'MeatHtonikaController': {'krovoglot', 'krovoglot_rotten'},
    'NissController': {'creature_niss', 'creature_niss_depth', 'creature_niss_lepro'},
    'ObserverController': {'creature_observer', 'creature_observer_lepro'},
    'PrisonerController': {None},
    'RatController': {None},
    'SpiderController': {
        'creature_spider_blood',
        'creature_spider_cave',
        'creature_spider_corpse',
        'creature_spider_rot',
        'spider_Bile_Matriarch',
        'spider_depth',
    },
}
JOURNAL = set.union(*CONTROLLERS.values(), {'creature_skeleton'}) - {None}
# Menu and background actors omitted by build_interactions. Each digest binds a tier's
# sorted (transform, controller) pairs, so a missing or swapped placement fails the export.
GUIDE_EXCLUDED = {
    'level2': {187440, 187457, 187466, 187474, 187477, 187506},
    'level4': {386090, 386091, 386092},
}
GUIDE_SIGNATURES = [
    '9093ddfe853c3aa6e4b9007800f7a8b0a57522f3e985ed427f19fd2dc9196cde',
    '37cdd11cde1801323f44b08a3fa9185e928d4badb2cb59e5e3fe9abe343ee42d',
    '6f81886dc3559e4e2e2be9f9205bb82dcd505472f9e0b0f4fbb295a2a7309404',
    '8777c6390f4a14875a2dcfa75ba4fb104ea323000ff1021e97ec8d0b6b7ab39b',
]
ICONS = {
    'CharacterBase': ('CharacterName', ['CharacterIcon']),
    'Buff': ('Name', ['Icon']),
    'JournalPanel': ('', ['BookIcon', 'PoemIcon']),
    'UserInterface': ('', ['NoteIcon']),
    'DeactivateTrapDialog': ('', ['BearTrapSprite', 'GasTrapSprite']),
}
# Only properties used to shade surfaces. No lightmap, reflection, post-FX or UI atlases.
SLOTS = set(
    """_MainTex _BaseMap _BaseColorMap _Albedo _AlbedoMap _Diffuse _DiffuseMap
_BumpMap _NormalMap _Normal _MetallicGlossMap _MetallicMap _SpecGlossMap _MaskMap
_OcclusionMap _EmissionMap _EmissiveColorMap _DetailAlbedoMap _DetailNormalMap _DetailMask""".split()
)
SCALARS = set(
    """_Color _BaseColor _EmissionColor _SpecColor _Metallic _Glossiness _GlossMapScale
_Smoothness _Cutoff _BumpScale _OcclusionStrength _Mode _Cull""".split()
)
SKIP = re.compile(
    r'navmesh|testroom|startmenu|inventorypreview|(^|[_ ])(?:vfx|particle|trigger|collider|invisible|lightshaft|fog|smoke)(?:[_ ]|$)',
    re.I,
)


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def temporary_output(stack, path):
    # Keep the exclusive handle through the write. Close before replacing on Windows.
    stream = NamedTemporaryFile(dir=path.parent, suffix='.partial', delete=False)
    stack.callback(Path(stream.name).unlink, missing_ok=True)
    return stack.enter_context(stream)


def write_atomic(path, payload):
    with ExitStack() as pending:
        stream = temporary_output(pending, path)
        stream.write(payload)
        stream.close()
        Path(stream.name).replace(path)


def save(path, value):
    write_atomic(path, dump(value) + b'\n')


def check(path, info, crc=False):
    if (
        path.is_symlink()
        or not path.is_file()
        or path.stat().st_size != info['bytes']
        or digest(path) != info['sha256']
    ):
        return False
    if crc:
        with ZipFile(path) as z:
            return z.testzip() is None
    return True


class Parts:
    """Entries are already compressed. Bound the ZIP including central directory bytes."""

    def __init__(self, folder, stage, limit=LIMIT):
        self.folder, self.stage, self.limit = folder, stage, limit
        self.files = []
        self.pending = ExitStack()
        self.z = None
        self.counts = collections.Counter()
        self.issues = collections.Counter()
        self.samples = []

    def issue(self, kind, key, exc):
        if isinstance(exc, MemoryError) or (isinstance(exc, OSError) and exc.errno in (28, 122)):
            raise exc
        self.issues[kind] += 1
        # Only include internal object IDs and exception types, never local paths.
        if len(self.samples) < 15:
            self.samples.append([kind, str(key), type(exc).__name__])

    def add(self, name, payload):
        size = self.limit - 2048
        for offset in range(0, len(payload), size):
            member = name if len(payload) <= size else f'{name}.part{offset // size + 1:04}'
            block = payload[offset : offset + size]
            cost = len(block) + 2 * len(member.encode()) + 128
            if self.z and self.used + cost > self.limit:
                self.finish()
            try:
                if not self.z:
                    self.path = self.folder / f'{self.stage}-{len(self.files) + 1:03}.zip'
                    self.tmp = temporary_output(self.pending, self.path)
                    self.z = self.pending.enter_context(ZipFile(self.tmp, 'w', compression=ZIP_STORED))
                    self.used = 128
                self.z.writestr(member, block)
            except BaseException:
                self.z = None
                self.pending.close()
                raise
            self.used += cost

    def json(self, name, value):
        self.add(name + '.json.gz', gzip.compress(dump(value), compresslevel=4, mtime=0))

    def finish(self):
        if not self.z:
            return
        archive, self.z = self.z, None
        with self.pending:
            archive.close()
            self.tmp.close()
            work = Path(self.tmp.name)
            if work.stat().st_size > self.limit:
                raise ValueError('Part size overflow')
            with ZipFile(work) as z:
                if z.testzip():
                    raise ValueError('Bad ZIP checksum')
            work.replace(self.path)
        self.files.append(
            dict(name=self.path.name, bytes=self.path.stat().st_size, sha256=digest(self.path))
        )
        print('  OK', self.path.name, flush=True)


def run_stage(folder, stage, job, inputs=None):
    state = folder / '.state' / f'{stage}.json'
    if not state.is_symlink() and state.is_file():
        old = json.loads(state.read_bytes())
        if (
            old['inputs'] == inputs
            and not old['issues']
            and all(check(folder / i['name'], i) for i in old['files'])
        ):
            print('Verified, skipping', stage, flush=True)
            return old
    print('Exporting', stage, flush=True)
    parts = Parts(folder, stage)
    try:
        data = job(parts)
        parts.finish()
    finally:
        parts.pending.close()
    record = dict(
        inputs=inputs,
        files=parts.files,
        counts=parts.counts,
        issues=parts.issues,
        samples=parts.samples,
        data=data,
    )
    save(state, record)
    gc.collect()
    return record


def source(root, name):
    path = root / name
    if name == 'unity_builtin_extra':
        path = root / 'Resources' / name
    if name == 'unity default resources' and not path.is_file():
        path = root.parent / name
    env = UnityPy.Environment()
    env.path = str(root)
    result = env.load_file(str(path))
    if not hasattr(result, 'objects'):
        raise ValueError(f'Cannot read {name}')
    return result


def ref(scene, pointer):
    if isinstance(pointer, dict):
        f, k = pointer['m_FileID'], pointer['m_PathID']
    else:
        f, k = pointer.m_FileID, pointer.m_PathID
    if not k:
        return None
    if not 0 <= f <= len(scene.externals):
        raise ValueError('Unknown file index')
    name = Path(scene.externals[f - 1].path.replace('\\', '/')).name if f else scene.name
    if not re.fullmatch(
        r'level\d+|[a-zA-Z0-9_.-]+\.assets|unity_builtin_extra|unity default resources', name
    ):
        raise ValueError('Unrecognised asset source')
    return f'{name}:{k}'


def groups(keys):
    by_file = collections.defaultdict(list)
    for key in sorted(keys):
        name, idx = key.rsplit(':', 1)
        by_file[name].append((key, int(idx)))
    return by_file.items()


def pixels(pic, limit):
    # Lossless RGBA, retained alpha and RGB under transparent pixels for packed masks.
    pic = pic.convert('RGBA')
    if limit and max(pic.size) > limit:
        from PIL import Image

        # Resize the four data channels independently (normal and mask alpha is not opacity).
        pic = Image.merge(
            'RGBA',
            tuple(
                c.resize(
                    tuple(max(1, round(v * limit / max(pic.size))) for v in pic.size),
                    Image.Resampling.LANCZOS,
                )
                for c in pic.split()
            ),
        )
    with io.BytesIO() as stream:
        pic.save(stream, 'PNG', compress_level=3)
        return stream.getvalue(), pic.size


def links_for(scene, fields, kind):
    if kind in ITEMS:
        key = fields.get('ItemName')
        if not key:
            return
        slots = ['Icon'] if (fields.get('Icon') or {}).get('m_PathID') else ['Image']
        group = 'item'
    else:
        label, slots = ICONS[kind]
        key = fields.get(label)
        group = kind
    for slot in slots:
        pointer = fields.get(slot)
        if isinstance(pointer, dict) and pointer.get('m_PathID'):
            yield (group, str(key if key is not None else slot), slot, ref(scene, pointer))


def script_header(obj, scene):
    if obj.byte_size < 28:
        return None, None
    obj.reset()
    head = obj.reader.read_bytes(28)
    f, script = struct.unpack_from('<iq', head, 16)
    if not 1 <= f <= len(scene.externals) or not scene.externals[f - 1].path.endswith(
        'globalgamemanagers.assets'
    ):
        return None, None
    return script, struct.unpack_from('<q', head, 4)[0]


def icon_node(generator, script, version):
    # The generated m_Enabled flag can lack the player header's 4-byte alignment.
    # Parse only the prefix up to the last field of interest.
    fullname = '.'.join(filter(None, (script.m_Namespace, script.m_ClassName)))
    label, slots = (
        ('ItemName', ['Image', 'Icon']) if script.m_ClassName in ITEMS else ICONS[script.m_ClassName]
    )
    return prefix_node(generator, script.m_AssemblyName, fullname, version, [label, *slots])


def prefix_node(generator, assembly, fullname, version, required):
    tree = generator.get_nodes_up(assembly, fullname)
    header = get_typetree_node(ClassIDType.MonoBehaviour, version).m_Children
    children = tree.m_Children
    if [c.m_Name for c in children[: len(header)]] != [c.m_Name for c in header]:
        raise ValueError('Unexpected component header')
    names = [c.m_Name for c in children]
    end = max(names.index(k) for k in required if k)
    tree.m_Children = [*header, *children[len(header) : end + 1]]
    return tree


def guide_signature(pairs):
    return hashlib.sha256(dump(sorted(pairs))).hexdigest()


def local_transform(scene, go, *components):
    owner = scene.objects[go]
    if owner.type.name != 'GameObject':
        raise ValueError('Expected a local GameObject')
    refs = [p.component for p in owner.parse_as_object().m_Component]
    local = {p.m_PathID for p in refs if not p.m_FileID}
    if not refs or refs[0].m_FileID or not local.issuperset(components):
        raise ValueError('Invalid component owner')
    tid = refs[0].m_PathID
    obj = scene.objects[tid]
    if obj.type.name not in ('Transform', 'RectTransform'):
        raise ValueError('Expected a local transform')
    if struct.unpack_from('<iq', obj.get_raw_data()) != (0, go):
        raise ValueError('Invalid transform owner')
    return tid


# Main height fields in the four audited 0.4.0.2 scene indices. Smaller fields
# (transitions, secret rooms and caves) share the same transform index.
TERRAIN_ROOTS = (179841, 238371, 250539, 297802)


def terrain_tiles(scene, expected):
    tiles = []
    for cid, obj in scene.objects.items():
        if obj.type.name != 'Terrain':
            continue
        component = obj.parse_as_object()
        owner = component.m_GameObject
        if owner.m_FileID:
            raise ValueError('Expected a local terrain owner')
        key = ref(scene, component.m_TerrainData)
        if not key:
            continue
        tiles.append(
            dict(
                transform=local_transform(scene, owner.m_PathID, cid),
                grid=key,
                enabled=bool(component.m_Enabled),
                draw=bool(component.m_DrawHeightmap),
            )
        )
    if sum(t['transform'] == expected for t in tiles) != 1:
        raise ValueError(f'Missing or duplicate main terrain in {scene.name}')
    return tiles


def pack_grid(archive, number, obj):
    """Preserve native heights and hole bytes. Do not resample or infer a floor."""
    if obj.type.name != 'TerrainData':
        raise ValueError('Expected a terrain data reference')
    grid = obj.read_typetree()['m_Heightmap']
    n = grid['m_Resolution']
    scale = [grid['m_Scale'][axis] for axis in 'xyz']
    heights = np.asarray(grid['m_Heights'])
    if (
        not 33 <= n <= 4097
        or (n - 1) & (n - 2)
        or not all(math.isfinite(v) and v > 0 for v in scale)
        or heights.shape != (n * n,)
        or heights.dtype.kind not in 'iu'
        or heights.min() < -32768
        or heights.max() > 32767
    ):
        raise ValueError('Invalid terrain grid')
    holes = bytes(grid['m_Holes'])
    metadata = dict(
        resolution=n,
        scale=scale,
        compressed=bool(grid['m_EnableHolesTextureCompression']),
        heights=f'{number}.i16',
        holes=f'{number}.u8',
    )
    archive.writestr(metadata['heights'], heights.astype('<i2').tobytes())
    archive.writestr(metadata['holes'], holes)
    return metadata


def export_terrain(root, out, files):
    tiers = []
    for name, expected in zip(TIERS, TERRAIN_ROOTS, strict=True):
        print('Checking', name, flush=True)
        tiers.append(terrain_tiles(source(root, name), expected))
        gc.collect()
    grids = {}
    keys = {t['grid'] for tiles in tiers for t in tiles}
    out.mkdir(parents=True, exist_ok=True)
    with ExitStack() as pending:
        stream = temporary_output(pending, out / 'Atlas-terrain.zip')
        with ZipFile(stream, 'w', ZIP_DEFLATED) as archive:
            for name, entries in groups(keys):
                if name not in files:
                    raise ValueError(f'Cannot locate terrain source {name}')
                scene = source(root, name)
                for key, index in entries:
                    grids[key] = pack_grid(archive, len(grids), scene.objects[index])
                del scene
                gc.collect()
            archive.writestr(
                'index.json', dump(dict(format=1, assembly=ASSEMBLY, tiers=tiers, grids=grids))
            )
        stream.close()
        path = out / 'Atlas-terrain.zip'
        Path(stream.name).replace(path)
    return path


def guide_scene(name, scene, scripts, nodes):
    items = []
    actors = {}
    characters = {}
    for cid, obj in scene.objects.items():
        if obj.type.name != 'MonoBehaviour':
            continue
        script, go = script_header(obj, scene)
        kind = scripts.get(script)
        if not kind or (kind not in ITEMS and name not in TIERS):
            continue
        if kind in CONTROLLERS:
            if go in actors:
                raise ValueError('Multiple creature controllers on the same GameObject')
            actors[go] = (cid, kind)
            continue
        schema = nodes['HandItem' if kind in ITEMS else 'CharacterBase']
        fields = obj.read_typetree(nodes=schema, check_read=False)
        ref = fields['m_GameObject']
        if not go or ref['m_FileID'] or ref['m_PathID'] != go:
            raise ValueError('Invalid component reference')
        if kind == 'CharacterBase':
            if go in characters:
                raise ValueError('Multiple CharacterBase components on the same GameObject')
            key = fields['CharacterName']
            characters[go] = (cid, key if key in JOURNAL else None)
        elif (key := fields['ItemName']) in GUIDE_ITEMS:
            size, weight = fields['ItemSize'], fields['Weight']
            if (
                type(size) is not int
                or size not in range(-1, 4)
                or not math.isfinite(weight)
                or weight < 0
            ):
                raise ValueError('Unexpected item size or weight')
            items.append((key, kind, size, weight, [name, local_transform(scene, go, cid), go, cid]))
    rows = []
    for go, (cid, kind) in actors.items():
        if go not in characters:
            raise ValueError('Missing CharacterBase on a mapped creature')
        base, key = characters[go]
        tid = local_transform(scene, go, cid, base)
        if tid in GUIDE_EXCLUDED.get(name, ()):
            continue
        rows.append([tid, go, cid, kind, base, key])
    return items, sorted(rows)


def guide_report(items, tiers):
    signatures = [guide_signature((r[0], r[3]) for r in rows) for rows in tiers]
    if signatures != GUIDE_SIGNATURES:
        raise ValueError('Creature transforms or controllers differ from the 0.4.0.2 map')
    grouped = collections.defaultdict(lambda: collections.defaultdict(list))
    for key, kind, size, weight, ref in items:
        grouped[key][kind, size, weight].append(ref)
    data = {
        key: [
            dict(kind=k, size=s, weight=w, refs=sorted(refs))
            for (k, s, w), refs in sorted(grouped[key].items())
        ]
        for key in sorted(grouped)
    }
    missing = sorted(GUIDE_ITEMS - data.keys())
    conflicts = [key for key in data if len(data[key]) > 1]
    unresolved = sum(r[-1] not in CONTROLLERS[r[3]] for rows in tiers for r in rows)
    return dict(
        assembly=ASSEMBLY,
        complete=not (missing or conflicts or unresolved),
        items=data,
        missing=missing,
        conflicts=conflicts,
        creatures=tiers,
        unresolved=unresolved,
    )


def guide_summary(report):
    found = len(report['items'])
    missing = len(report['missing'])
    lines = [f'Item keys found: {found} of {found + missing}. Missing: {missing}.']
    if variants := len(report['conflicts']):
        lines.append(f'Keys with multiple definitions: {variants}. All variants saved.')
    lines.append(
        f'Creature placements: {sum(map(len, report["creatures"]))}. '
        f'Unresolved journal links: {report["unresolved"]}.'
    )
    return '\n'.join(lines)


def export_guides(root, out, files):
    required = {
        'globalgamemanagers.assets',
        'resources.assets',
        *(f'level{i}' for i in range(6)),
        *(f'sharedassets{i}.assets' for i in range(6)),
    }
    if not required.issubset(files):
        raise ValueError('Missing Spark 0.4.0.2 scenes or shared assets')
    managers = source(root, 'globalgamemanagers.assets')
    scripts = {}
    for cid, obj in managers.objects.items():
        if obj.type.name != 'MonoScript':
            continue
        script = obj.parse_as_object()
        if script.m_AssemblyName.removesuffix('.dll') != 'Assembly-CSharp':
            continue
        ns, kind = script.m_Namespace, script.m_ClassName
        if (
            (ns == 'HandItems' and kind in ITEMS)
            or (ns == 'Creatures' and kind in CONTROLLERS)
            or (not ns and kind == 'CharacterBase')
        ):
            scripts[cid] = kind
    generator = TypeTreeGenerator(managers.unity_version)
    generator.load_local_dll_folder(str(root / 'Managed'))
    # Derived inventory types all begin with the same serialized HandItem fields.
    version = next(iter(managers.objects.values())).version
    nodes = {
        'HandItem': prefix_node(
            generator,
            'Assembly-CSharp.dll',
            'HandItems.HandItem',
            version,
            ['ItemName', 'ItemSize', 'Weight'],
        ),
        'CharacterBase': prefix_node(
            generator, 'Assembly-CSharp.dll', 'CharacterBase', version, ['CharacterName']
        ),
    }
    del managers
    found = []
    tiers = []
    for name in sorted(required - {'globalgamemanagers.assets'}):
        print('Checking', name, flush=True)
        items, actors = guide_scene(name, source(root, name), scripts, nodes)
        found.extend(items)
        if name in TIERS:
            tiers.append(actors)
        gc.collect()
    report = guide_report(found, tiers)
    out.mkdir(parents=True, exist_ok=True)
    save(out / 'Atlas-guides.json', report)
    return report


def icon_refs(root, files, parts):
    managers = source(root, 'globalgamemanagers.assets')
    generator = TypeTreeGenerator(managers.unity_version)
    generator.load_local_dll_folder(str(root / 'Managed'))
    scripts = {
        k: o.parse_as_object() for k, o in managers.objects.items() if o.type.name == 'MonoScript'
    }
    selected = {
        k: v
        for k, v in scripts.items()
        if v.m_ClassName in ITEMS | ICONS.keys()
        and v.m_AssemblyName.removesuffix('.dll') == 'Assembly-CSharp'
    }
    if not any(s.m_ClassName in ITEMS for s in selected.values()):
        parts.issue('missing_item_classes', 'globalgamemanagers.assets', ValueError())
    nodes = {}
    links = set()
    for name in files:
        print('  Icon links', name, flush=True)
        scene = source(root, name)
        obj = None
        for obj in scene.objects.values():
            if obj.type.name != 'MonoBehaviour':
                continue
            script, _ = script_header(obj, scene)
            if script not in selected:
                continue
            try:
                desc = selected[script]
                if script not in nodes:
                    nodes[script] = None
                    nodes[script] = icon_node(generator, desc, obj.version)
                if nodes[script] is None:
                    raise ValueError('Missing icon schema')
                fields = obj.read_typetree(nodes=nodes[script], check_read=False)
                links.update(links_for(scene, fields, desc.m_ClassName))
            except Exception as error:
                parts.issue('icon_fields', f'{name}:{obj.path_id}', error)
        del obj, scene
        gc.collect()
    return sorted(links)


def export_icons(root, files, parts):
    links = icon_refs(root, files, parts)
    refs = {link[-1] for link in links}
    images = {}
    written = set()
    for name, entries in groups(refs):
        scene = load_ref(root, name, parts)
        if not scene:
            continue
        previous = obj = sprite = None
        for key, idx in entries:
            try:
                obj = scene.objects[idx]
                if obj.type.name != 'Sprite':
                    raise ValueError('Expected icon Sprite')
                sprite = obj.parse_as_object()
                # UnityPy's sprite cache is keyed by path ID without its file ID.
                rd = sprite.m_RD
                current = (rd.texture.m_FileID, rd.alphaTexture.m_FileID if rd.alphaTexture else 0)
                if (
                    current != previous
                    or sprite.m_SpriteAtlas
                    or sprite.m_AtlasTags
                    or len(scene._cache) >= 6
                ):
                    scene._cache.clear()
                previous = None if sprite.m_SpriteAtlas or sprite.m_AtlasTags else current
                raw, dims = pixels(sprite.image, 512)
                uid = hashlib.sha256(raw).hexdigest()
                if uid not in written:
                    parts.add(f'icons/{uid}.png', raw)
                    written.add(uid)
                images[key] = [sprite.m_Name, uid, *dims]
            except Exception as error:
                parts.issue('icon', key, error)
        del scene, obj, sprite
        gc.collect()
    parts.counts.update(
        icon_links=len(links),
        sprites=len(images),
        unique_icons=len(written),
        item_keys=len({k for kind, k, _, refid in links if kind == 'item' and refid in images}),
    )
    if not parts.counts['item_keys']:
        parts.issue('no_items', 'item', ValueError())
    if not images:
        parts.issue('no_icons', 'sprite', ValueError())
    parts.json('icons/index', dict(links=links, images=images))
    return None


def transform_record(blob):
    # Audited v22 player layout. Pointers are (int32 file, int64 path).
    go = struct.unpack_from('<q', blob, 4)[0]
    children = struct.unpack_from('<I', blob, 52)[0]
    parent = struct.unpack_from('<q', blob, 60 + 12 * children)[0]
    return go, parent, struct.unpack_from('<10f', blob, 12)


def name_record(blob):
    offset = 8 + 12 * struct.unpack_from('<I', blob)[0]
    length = struct.unpack_from('<I', blob, offset)[0]
    if offset + 4 + length >= len(blob):
        raise ValueError('Invalid GameObject')
    return blob[offset + 4 : offset + 4 + length].decode('utf8', 'replace'), bool(blob[-1])


def extend_mesh(table, key, first, count):
    # None denotes a complete unbatched mesh. Never export unrelated submeshes
    # of a static batch just because one renderer uses the same Unity mesh.
    if not count:
        table[key] = None
    elif table.setdefault(key, set()) is not None:
        table[key].update(range(first, first + count))


def chain(nodes, tid):
    path = []
    while tid:
        if len(path) > 256 or tid not in nodes:
            raise ValueError('Invalid transform hierarchy')
        path.append(tid)
        tid = nodes[tid][1]
    return path


# On tier I the fifth secret grate leads into a room also used by the
# opening scene. Only these level2 branches belong to the playable area.
ASTRAL_BRANCHES = {
    179336: 'StartMenuCave',
    179406: 'pivot',  # rock walls and collapsed floor
    179471: 'ROOM_StartScene',
    179476: 'HolyRoom',
    179645: 'pivot',  # corpse and containers
    179945: 'pivot',  # dropped item
    180503: 'ROOM',
    228564: 'pivot_LandslideHole',
}


def skip_renderer(tier, path, nodes, names):
    # chain() runs from the renderer to the root. Do not exempt siblings,
    # menu props, or helpers nested inside the playable branches.
    def title(t):
        return names[nodes[t][0]][0]

    if (
        tier == 1
        and len(path) >= 4
        and path[-3:] == [219839, 180795, 180464]
        and title(219839) == 'Room_StartMenu'
        and title(180795) == 'pivot_Room_StartMenu'
        and ASTRAL_BRANCHES.get(path[-4]) == title(path[-4])
    ):
        path = path[:-3]
        if path[-1] == 179336:
            path = path[:-1]
    return any(
        SKIP.search(title(t)) or title(t).startswith(('ChestFill', 'CupboardTechnicalLong_Filling'))
        for t in path
    )


def export_scene(root, tier, parts, boxes_only=False):
    scene = source(root, TIERS[tier - 1])
    names, ids, nodes, filters = {}, {}, {}, {}
    interactive = set()
    boxes = set()
    box_meshes, box_mats, linked = set(), set(), set()
    managers = source(root, 'globalgamemanagers.assets')
    marked = {
        k: o.parse_as_object().m_ClassName
        for k, o in managers.objects.items()
        if o.type.name == 'MonoScript'
        and o.parse_as_object().m_ClassName
        in {'BoxAction', 'CharacterBase', 'HiddenDoor', 'Door', 'Trap', 'Key'}
    }
    del managers
    for k, obj in scene.objects.items():
        typ = obj.type.name
        if typ == 'GameObject':
            names[k] = name_record(obj.get_raw_data())
        elif typ in ('Transform', 'RectTransform'):
            nodes[k] = transform_record(obj.get_raw_data())
            ids[nodes[k][0]] = k
        elif typ == 'MeshFilter':
            f = obj.parse_as_object()
            filters[f.m_GameObject.m_PathID] = f.m_Mesh
        elif typ == 'MonoBehaviour':
            script, go = script_header(obj, scene)
            if script in marked:
                interactive.add(go)
                if marked[script] == 'BoxAction':
                    boxes.add(go)
    kept = set()
    renders = []
    meshes = {}
    materials = set()
    for key, obj in scene.objects.items():
        if obj.type.name not in ('MeshRenderer', 'SkinnedMeshRenderer'):
            continue
        parts.counts['renderers_scanned'] += 1
        try:
            r = obj.parse_as_object()
            go = r.m_GameObject.m_PathID
            if not r.m_Enabled:
                parts.counts['disabled'] += 1
                continue
            tid = ids[go]
            path = chain(nodes, tid)
            owner = next((nodes[t][0] for t in path if nodes[t][0] in boxes), None)
            if boxes_only and owner is None:
                parts.counts['outside_containers'] += 1
                continue
            if skip_renderer(tier, path, nodes, names):
                parts.counts['helpers'] += 1
                continue
            inactive = any(not names[nodes[t][0]][1] for t in path)
            if inactive and not any(nodes[t][0] in interactive for t in path):
                parts.counts['inactive'] += 1
                continue
            skinned = obj.type.name == 'SkinnedMeshRenderer'
            ptr = r.m_Mesh if skinned else filters.get(go)
            if ptr is None or not ptr.m_PathID:
                parts.counts['without_mesh'] += 1
                continue
            mesh = ref(scene, ptr)
            slots = [ref(scene, p) for p in r.m_Materials]
            batch = r.m_StaticBatchInfo
            count = batch.subMeshCount if batch else 0
            first = batch.firstSubMesh if count else 0
            basis = r.m_StaticBatchRoot.m_PathID if count else tid
            if basis != tid:
                kept.update(chain(nodes, basis))
            kept.update(path)
            extend_mesh(meshes, mesh, first, count)
            materials.update(x for x in slots if x)
            if owner is not None:
                linked.add(owner)
                box_meshes.add(mesh)
                box_mats.update(k for k in slots if k)
            renders.append(
                [tid, mesh, slots, basis, first, count, int(inactive), int(skinned), ids.get(owner, 0)]
            )
        except Exception as error:
            parts.issue('renderer', key, error)
    if not renders:
        raise ValueError(f'No usable renderers in tier {tier}')
    if not linked:
        parts.issue('no_box_renderers', tier, ValueError())
    transforms = [
        [i, nodes[i][1], nodes[i][0], *names[nodes[i][0]], *nodes[i][2]] for i in sorted(kept)
    ]
    parts.json(
        f'scene/tier-{tier}',
        dict(
            origin=ORIGINS[tier - 1],
            transforms=transforms,
            renderers=renders,
            unlinked_boxes=sorted(ids[go] for go in boxes - linked if go in ids),
        ),
    )
    parts.counts.update(
        box_roots=len(boxes),
        boxes_with_renderer=len(linked),
        renderers=len(renders),
        nodes=len(kept),
        skinned=sum(row[7] for row in renders),
    )
    return dict(
        meshes={k: sorted(v) if v is not None else None for k, v in meshes.items()},
        materials=sorted(materials),
        box_meshes=sorted(box_meshes),
        box_mats=sorted(box_mats),
    )


def collect_scenes(stages):
    meshes = {}
    materials = set()
    for stage in stages:
        for key, ids in stage['data']['meshes'].items():
            if ids is None:
                meshes[key] = None
            elif meshes.setdefault(key, set()) is not None:
                meshes[key].update(ids)
        materials.update(stage['data']['materials'])
    return meshes, materials


def load_ref(root, name, parts):
    try:
        return source(root, name)
    except (OSError, ValueError) as error:
        parts.issue('missing_file', name, error)
        return None


def export_materials(root, keys, box_mats, parts):
    catalog = {}
    textures = set()
    box_textures = set()
    for name, entries in groups(keys):
        scene = load_ref(root, name, parts)
        if not scene:
            continue
        for key, idx in entries:
            try:
                mat = scene.objects[idx].parse_as_object()
                saved = mat.m_SavedProperties
                maps = {}
                for slot, t in saved.m_TexEnvs:
                    if slot not in SLOTS or not t.m_Texture.m_PathID:
                        continue
                    tex = ref(scene, t.m_Texture)
                    maps[slot] = [tex, t.m_Scale.x, t.m_Scale.y, t.m_Offset.x, t.m_Offset.y]
                params = {k: v for k, v in saved.m_Floats if k in SCALARS and np.isfinite(v)}
                for k, c in saved.m_Colors:
                    if k in SCALARS:
                        params[k] = [c.r, c.g, c.b, c.a]
                catalog[key] = [mat.m_Name, maps, params]
                if key in box_mats:
                    box_textures.update(row[0] for row in maps.values())
                textures.update(row[0] for row in maps.values())
            except Exception as e:
                parts.issue('material', key, e)
        del scene
        gc.collect()
    parts.counts.update(
        materials=len(catalog), requested_materials=len(keys), requested_textures=len(textures)
    )
    if not textures:
        parts.issue('no_surface_textures', 'materials', ValueError())
    parts.json('materials', catalog)
    return sorted(textures), sorted(box_textures)


def mesh_arrays(handler, subs, selected):
    chunks = []
    ranges = []
    offset = 0
    stride = 2 if handler.m_Use16BitIndices else 4
    if selected is not None and any(i < 0 or i >= len(subs) for i in selected):
        raise ValueError('Invalid static batch range')
    for i, sub in enumerate(subs):
        if (selected is not None and i not in selected) or not sub.indexCount:
            continue
        if sub.topology != 0 or sub.indexCount % 3 or sub.firstByte % stride:
            raise ValueError('Unsupported topology')
        start = sub.firstByte // stride
        group = np.asarray(handler.m_IndexBuffer[start : start + sub.indexCount], dtype=np.int64) + (
            sub.baseVertex or 0
        )
        if len(group) != sub.indexCount:
            raise ValueError('Incomplete mesh')
        ranges.append([i, offset, len(group)])
        chunks.append(group)
        offset += len(group)
    if not chunks:
        raise ValueError('Empty mesh')
    indices = np.concatenate(chunks)
    if indices.min() < 0 or indices.max() >= len(handler.m_Vertices):
        raise ValueError('Index outside mesh')
    keep, packed = np.unique(indices, return_inverse=True)
    arrays = {
        'indices': packed.astype('<u2' if len(keep) <= 65536 else '<u4'),
        'ranges': np.asarray(ranges, dtype='<u4'),
    }
    for key, attr, width in [
        ('xyz', 'Vertices', 3),
        ('normal', 'Normals', 3),
        ('uv', 'UV0', 2),
        ('uv1', 'UV1', 2),
        ('tangent', 'Tangents', 4),
        ('rgba', 'Colors', 4),
    ]:
        values = getattr(handler, 'm_' + attr, None)
        if values is None or not len(values):
            continue
        array = np.asarray(values, dtype='<f4')
        if array.ndim != 2 or array.shape[1] < width or len(array) != len(handler.m_Vertices):
            if key == 'xyz':
                raise ValueError('Invalid positions')
            continue
        chosen = array[keep, :width]
        if not np.isfinite(chosen).all():
            if key == 'xyz':
                raise ValueError('Invalid positions')
            continue
        arrays[key] = chosen
    if 'xyz' not in arrays:
        raise ValueError('Missing vertices')
    return arrays


def pack_mesh(root, obj, selected):
    mesh = obj.parse_as_object()
    stream = mesh.m_StreamData
    if stream and stream.path:
        filename = Path(stream.path).name
        if not filename.lower().endswith('.ress'):
            raise ValueError('Not a mesh stream')
        with (root / filename).open('rb') as f:
            f.seek(stream.offset)
            raw = f.read(stream.size)
        if len(raw) != stream.size:
            raise ValueError('Short mesh stream')
        mesh.m_VertexData.m_DataSize = raw
        stream.path = ''
    handler = MeshHandler(mesh)
    handler.process()
    arrays = mesh_arrays(handler, mesh.m_SubMeshes, selected)
    with io.BytesIO() as buf:
        np.savez_compressed(buf, **arrays)
        return mesh.m_Name, buf.getvalue(), len(arrays['indices']) // 3


def assets(root, keys, parts, kind, limit=1024):
    catalog = {}
    written = set()
    for name, entries in groups(keys):
        print(' ', name, len(entries), kind, flush=True)
        scene = load_ref(root, name, parts)
        if not scene:
            continue
        obj = None
        for key, idx in entries:
            try:
                obj = scene.objects[idx]
                if kind == 'meshes':
                    label, raw, stats = pack_mesh(root, obj, keys[key])
                    ext = 'npz'
                    parts.counts['triangles'] += stats
                else:
                    if obj.type.name != 'Texture2D':
                        raise ValueError('Expected surface Texture2D')
                    tex = obj.parse_as_object()
                    label = tex.m_Name
                    raw, stats = pixels(tex.image, limit)
                    ext = 'png'
                    del tex
                uid = hashlib.sha256(raw).hexdigest()
                if uid not in written:
                    parts.add(f'{kind}/{uid}.{ext}', raw)
                    written.add(uid)
                catalog[key] = [label, uid, stats]
                del raw
            except Exception as exc:
                parts.issue(kind, key, exc)
        del scene, obj
        gc.collect()
    if keys and not catalog:
        parts.issue('no_' + kind, kind, ValueError())
    index = 'box-index' if '-box-' in parts.stage else 'index'
    parts.json(kind + '/' + index, catalog)
    parts.counts.update(
        {kind: len(catalog), 'unique_' + kind: len(written), 'expected_' + kind: len(keys)}
    )


def summary(out, stages, mode, limit, complete):
    report = dict(
        format=1,
        game='Spark 0.4.0.2 Mono',
        assembly=ASSEMBLY,
        mode=mode,
        texture_limit=limit,
        complete=complete,
        stages={
            k: {key: value for key, value in stage.items() if key != 'data'}
            for k, stage in stages.items()
        },
    )
    save(out / 'Atlas-report.json', report)
    return report


def verify(folder):
    report = json.loads((folder / 'Atlas-report.json').read_bytes())
    files = [item for v in report['stages'].values() for item in v['files']]
    for entry in files:
        if not re.fullmatch('[a-z0-9-]+\\.zip', entry['name']) or not check(
            folder / entry['name'], entry, True
        ):
            raise ValueError(f'Invalid or missing part {entry["name"]}')
    print('Checked ZIP parts', len(files), 'MiB', round(sum(v['bytes'] for v in files) / 1024**2, 1))
    if not files:
        raise ValueError('Empty export')
    if not report['complete']:
        raise ValueError('Interrupted export. Repeat the original command to resume.')
    return report


def run(root, out, icons_only, limit, boxes_only=False, guides_only=False, terrain_only=False):
    root, out = root.resolve(), out.resolve()
    if (root / 'Contents/Resources/Data').is_dir():
        root = root / 'Contents/Resources/Data'
    dll = root / 'Managed/Assembly-CSharp.dll'
    if not dll.is_file() or digest(dll) != ASSEMBLY:
        raise ValueError(
            'Expected the audited Spark 0.4.0.2 Mono installation. '
            'Use --data with sid.app on macOS or the game’s *_Data folder on Windows.'
        )
    game = root.parent if root.name.lower().endswith('_data') else root
    if (
        out.is_relative_to(game)
        or out.is_relative_to(root.resolve())
        or any(p.suffix.lower() == '.app' and out.is_relative_to(p) for p in root.parents)
    ):
        raise ValueError('Choose an output directory outside the game.')
    files = sorted(
        p.name
        for p in root.iterdir()
        if p.is_file()
        and re.fullmatch(
            r'level[0-5]|sharedassets\d+\.assets|resources\.assets|globalgamemanagers\.assets', p.name
        )
    )
    if not {*TIERS, 'globalgamemanagers.assets'}.issubset(files):
        raise ValueError('Missing tier files.')
    if terrain_only:
        return export_terrain(root, out, files)
    if guides_only:
        return export_guides(root, out, files)
    stamp = hashlib.sha256(
        dump(
            [
                digest(Path(__file__)),
                icons_only,
                boxes_only,
                limit,
                [
                    (name, (root / name).stat().st_size, (root / name).stat().st_mtime_ns)
                    for name in sorted(files + [p.name for p in root.glob('*.resS')])
                ],
            ]
        )
    ).hexdigest()
    state = out / '.state'
    marker = state / 'stamp'
    if state.resolve() != state or marker.is_symlink():
        raise ValueError('Choose an export folder without redirected state files.')
    if out.exists() and any(out.iterdir()) and not marker.is_file():
        raise ValueError('Output directory is not an Atlas export. Choose another --out folder.')
    state.mkdir(exist_ok=True, parents=True)
    if marker.is_file() and marker.read_text() != stamp:
        raise ValueError('Source, script or settings changed. Use a fresh --out folder.')
    write_atomic(marker, stamp.encode('ascii'))
    stages = {}
    mode = 'icons' if icons_only else ('containers+icons' if boxes_only else 'map+icons')
    print('Output', out, flush=True)

    def step(name, job):
        inputs = None
        if not name.startswith(('01-', '02-')):
            deps = [v['data'] for k, v in stages.items() if k.startswith(('02-', '03-'))]
            inputs = hashlib.sha256(dump(deps)).hexdigest()
        result = run_stage(out, name, job, inputs)
        stages[name] = result
        print('  Counts', dict(result['counts']), 'issues', dict(result['issues']), flush=True)
        summary(out, stages, mode, limit, False)
        return result['data']

    step('01-icons', lambda p: export_icons(root, files, p))
    if not icons_only:
        tiers = []
        for i in range(1, 5):
            stage = f'02-tier-{i}'
            step(stage, lambda p, tier=i: export_scene(root, tier, p, boxes_only))
            tiers.append(stages[stage])
        meshes, mats = collect_scenes(tiers)
        box_mats = {key for t in tiers for key in t['data']['box_mats']}
        box_keys = {key for t in tiers for key in t['data']['box_meshes']}
        textures, box_tex = step('03-materials', lambda p: export_materials(root, mats, box_mats, p))
        # Assign shared dependencies to the container packs once.
        step('04-box-meshes', lambda p: assets(root, {k: meshes[k] for k in box_keys}, p, 'meshes'))
        step('05-box-textures', lambda p: assets(root, box_tex, p, 'textures', limit))
        if boxes_only:
            return summary(out, stages, mode, limit, True)
        step(
            '04-meshes',
            lambda p: assets(root, {k: v for k, v in meshes.items() if k not in box_keys}, p, 'meshes'),
        )
        step('05-textures', lambda p: assets(root, set(textures) - set(box_tex), p, 'textures', limit))
    return summary(out, stages, mode, limit, True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=GAME)
    parser.add_argument('--out', type=Path, help='Destination outside the game')
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument(
        '--containers-only',
        action='store_true',
        help='Limit scene dependencies to containers, also include linked icons',
    )
    scope.add_argument('--icons-only', action='store_true', help='Extract only linked icons')
    parser.add_argument(
        '--size', type=int, choices=(512, 1024, 2048), default=1024, help='Max texture edge'
    )
    scope.add_argument(
        '--guides-only', action='store_true', help='Write only the item and bestiary checks as JSON'
    )
    scope.add_argument(
        '--terrain-only',
        action='store_true',
        help='Export only terrain heights and hole masks for all four tiers',
    )
    scope.add_argument('--verify', type=Path, help='Verify completed folder without opening the game')
    args = parser.parse_args()
    if args.terrain_only:
        out = (args.out or Path.home() / 'Desktop' / 'Atlas-Terrain').expanduser().resolve()
        report = run(args.data.expanduser(), out, False, args.size, terrain_only=True)
        print('Saved', report)
        return
    if args.guides_only:
        out = (args.out or Path.home() / 'Desktop' / 'Atlas-Guides').expanduser().resolve()
        report = run(args.data.expanduser().resolve(), out, False, args.size, guides_only=True)
        print('Saved', out / 'Atlas-guides.json')
        print(guide_summary(report), flush=True)
        if not report['complete']:
            sys.exit('Some entries need checking. Keep Atlas-guides.json for review.')
        print('All guide checks passed.')
        return
    if args.verify:
        report = verify(args.verify.expanduser().resolve())
    else:
        dest = (
            'Atlas-Icons'
            if args.icons_only
            else ('Atlas-Containers' if args.containers_only else 'Atlas-Map')
        )
        out = (args.out or Path.home() / 'Desktop' / dest).expanduser().resolve()
        run(args.data.expanduser().resolve(), out, args.icons_only, args.size, args.containers_only)
        report = verify(out)
        print('Report', out / 'Atlas-report.json')
    issues = sum(sum(v['issues'].values()) for v in report['stages'].values())
    if issues:
        sys.exit(
            f'Finished with {issues} issues. Keep the partial results and check Atlas-report.json.'
        )
    else:
        print('Finished. No reported errors.')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        sys.exit('Interrupted. Repeat the same command to resume.')
    except (OSError, ValueError) as exc:
        sys.exit(f'Export failed. {exc}')
