"""Share the benchmark TypeScript loader when running tests as individual scripts."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'bench'))
from browser_scripts import script as script
