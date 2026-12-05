"""Package only application files; never bundle company data or local secrets."""
from pathlib import Path
import hashlib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'artifacts' / '153-entrega.zip'
FILES = ['README.md', 'package.json', 'package-lock.json', 'vite.config.js',
         'index.html', 'server.py', 'security.py', 'content.py', 'site-content-defaults.json', 'manage_admin.py', 'initial-admin.json',
         'catalogo-inicial.json', '.env.example', '.gitignore',
         'test_catalog.py', 'test_security.py', 'test_local_server.py', 'test_persistence.py', 'check_email.py', 'test_email_setup.py']
DIRECTORIES = ['src', 'public', 'scripts', 'dist']


def package():
    if not (ROOT / 'dist' / 'index.html').is_file():
        raise SystemExit('Execute npm run build antes de empacotar.')
    OUTPUT.parent.mkdir(exist_ok=True)
    paths = [ROOT / name for name in FILES]
    for name in DIRECTORIES:
        paths.extend(p for p in (ROOT / name).rglob('*')
                     if p.is_file() and '__pycache__' not in p.parts and p.suffix != '.pyc')
    for path in paths:
        if not path.resolve().is_relative_to(ROOT):
            raise SystemExit('Arquivo fora da pasta do projeto.')
    with zipfile.ZipFile(OUTPUT, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(set(paths)):
            archive.write(path, path.relative_to(ROOT).as_posix())
    checksum = hashlib.sha256(OUTPUT.read_bytes()).hexdigest()
    OUTPUT.with_suffix('.zip.sha256').write_text(f'{checksum}  {OUTPUT.name}\n', encoding='utf-8')
    print(f'Entrega criada: {OUTPUT.name} ({OUTPUT.stat().st_size:,} bytes). Inclui administrador inicial com hash; exclui banco local, fotos privadas e credenciais de serviços.')


if __name__ == '__main__':
    package()
