"""Versioned editorial content. Plain text only; administrators own publication."""
import copy
import json
import re
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

DEFAULTS = json.loads((Path(__file__).parent / 'site-content-defaults.json').read_text(encoding='utf-8'))
SYSTEMS = {'boraaqui', 'food', 'pdv', 'pdv-mais', 'sorteio'}


def state(conn):
    row = conn.execute("SELECT value FROM metadata WHERE key='site_content'").fetchone()
    return json.loads(row[0]) if row else {
        'version': 0, 'draft': copy.deepcopy(DEFAULTS), 'published': copy.deepcopy(DEFAULTS), 'publishedAt': None}


def text(value, label, limit=2000, required=True):
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError(f'Confira {label} (máximo de {limit} caracteres).')
    if any(ord(c) < 32 and c not in '\n\r\t' for c in value):
        raise ValueError(f'Confira os caracteres em {label}.')
    return value.strip()


def flag(value):
    if type(value) is not bool:
        raise ValueError('Confira a visibilidade do conteúdo.')
    return value


def https_url(value):
    value = text(value, 'o endereço', 2000)
    parts = urlsplit(value)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or any(c.isspace() for c in value):
        raise ValueError('Use um endereço HTTPS válido, sem usuário ou senha.')
    if parts.port not in {None, 443}:
        raise ValueError('Use um endereço HTTPS na porta padrão.')
    return value


def video_url(value):
    if isinstance(value, str) and re.fullmatch(r'/media/[a-f0-9]{32}\.(mp4|webm)', value):
        return value, 'file', value
    value = https_url(value)
    parts = urlsplit(value)
    host = parts.hostname.lower()
    if host in {'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'}:
        identifier = parts.path.strip('/') if host == 'youtu.be' else parse_qs(parts.query).get('v', [''])[0]
        if parts.path.startswith(('/embed/', '/shorts/')):
            identifier = parts.path.split('/')[2]
        if re.fullmatch(r'[A-Za-z0-9_-]{11}', identifier):
            return value, 'embed', 'https://www.youtube-nocookie.com/embed/' + identifier
    elif host in {'vimeo.com', 'www.vimeo.com', 'player.vimeo.com'}:
        identifier = parts.path.rstrip('/').split('/')[-1]
        if re.fullmatch(r'[0-9]{6,12}', identifier):
            return value, 'embed', 'https://player.vimeo.com/video/' + identifier
    elif parts.path.lower().endswith('.mp4'):
        return value, 'file', value
    raise ValueError('Use um link de vídeo do YouTube, Vimeo ou de um arquivo MP4 HTTPS.')


def image_url(value):
    if not value:
        return ''
    if isinstance(value, str) and re.fullmatch(r'/media/[a-f0-9]{32}\.(png|jpg|webp)', value):
        return value
    return https_url(value)


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get('landing'), dict):
        raise ValueError('Confira o conteúdo da página inicial.')
    landing = data['landing']
    result = {'landing': {}, 'blocks': [], 'videos': [], 'faqs': []}
    for section, fields in DEFAULTS['landing'].items():
        if section == 'order':
            order = landing.get('order')
            if not isinstance(order, list) or len(order) != len(fields) or any(not isinstance(k, str) for k in order) or set(order) != set(fields):
                raise ValueError('Confira a ordem das seções da página inicial.')
            result['landing']['order'] = order
            continue
        current = landing.get(section)
        if not isinstance(current, dict):
            raise ValueError('Confira as seções da página inicial.')
        result['landing'][section] = {key: flag(current.get(key)) if isinstance(default, bool)
                                     else text(current.get(key), 'o campo ' + key, 2000 if key in {'description', 'lead'} else 180)
                                     for key, default in fields.items()}
    for key, maximum in [('blocks', 20), ('videos', 100), ('faqs', 100)]:
        entries = data.get(key)
        if not isinstance(entries, list) or len(entries) > maximum:
            raise ValueError(f'Use até {maximum} itens em {key}.')
        seen = set()
        for item in entries:
            if not isinstance(item, dict) or not isinstance(item.get('id'), str) or not re.fullmatch(r'[a-zA-Z0-9-]{1,64}', item['id']) or item['id'] in seen:
                raise ValueError('Identificação de conteúdo inválida ou repetida.')
            seen.add(item['id'])
            entry = {'id': item['id'], 'published': flag(item.get('published'))}
            if key in {'videos', 'faqs'}:
                if item.get('system') not in SYSTEMS | {'all'}:
                    raise ValueError('Escolha um sistema válido para o conteúdo.')
                entry['system'] = item['system']
            if key == 'videos':
                url, kind, embed = video_url(item.get('url'))
                entry.update(title=text(item.get('title'), 'o título', 180), description=text(item.get('description', ''), 'a descrição', 1500, False), url=url, kind=kind, embedUrl=embed)
            elif key == 'faqs':
                entry.update(question=text(item.get('question'), 'a pergunta', 250), answer=text(item.get('answer'), 'a resposta', 4000))
            else:
                entry.update(title=text(item.get('title'), 'o título', 180), description=text(item.get('description'), 'o texto', 4000), image=image_url(item.get('image', '')), imageAlt=text(item.get('imageAlt', ''), 'a descrição da imagem', 200, False))
            result[key].append(entry)
    return result


def public_content(saved):
    result = copy.deepcopy(saved['published'])
    for key in ['blocks', 'videos', 'faqs']:
        result[key] = [item for item in result[key] if item['published']]
    return result
