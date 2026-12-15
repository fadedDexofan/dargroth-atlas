"""Check embedded browser probes in the Python harness without launching a browser."""

import ast
from pathlib import Path

from probes import script as resolve_probe

ROOT = Path(__file__).resolve().parents[1]
# The selector precedes the expression in these two Playwright methods.
SELECTORS = {'eval_on_selector', 'eval_on_selector_all'}
METHODS = SELECTORS | {
    'evaluate',
    'evaluate_all',
    'evaluate_handle',
    'add_init_script',
    'wait_for_function',
}


def inspect(path):
    calls = 0
    tree = ast.parse(path.read_text(encoding='utf8'), filename=str(path))
    for call in ast.walk(tree):
        if not isinstance(call, ast.Call):
            continue
        fn = call.func
        where = f'{path.name}:{call.lineno}'
        if isinstance(fn, ast.Attribute) and fn.attr in METHODS:
            i = int(fn.attr in SELECTORS)
            arg = (
                call.args[i]
                if len(call.args) > i
                else next(
                    (kw.value for kw in call.keywords if kw.arg in {'script', 'expression'}), None
                )
            )
            assert arg is not None, where
            assert not isinstance(arg, (ast.Constant, ast.JoinedStr)), (
                f'Inline browser script at {where}'
            )
        if not isinstance(fn, ast.Name) or fn.id != 'script' or len(call.args) != 2:
            continue
        module, name = call.args
        assert isinstance(module, ast.Constant) and module.value.endswith('.ts'), where
        if isinstance(name, ast.Constant):
            assert resolve_probe(module.value, name.value), where
            calls += 1
    return calls


def main():
    sources = [path for folder in ('bench', 'tests') for path in (ROOT / folder).rglob('*.py')]
    count = sum(inspect(path) for path in sources)
    assert count > 0
    print(f'Resolved {count} literal TypeScript probe references across {len(sources)} Python files')


if __name__ == '__main__':
    main()
