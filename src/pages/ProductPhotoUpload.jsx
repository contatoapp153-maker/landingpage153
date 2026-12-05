import { useRef, useState } from 'react';
import { UploadCloud, ImagePlus } from 'lucide-react';
import { ErrorMessage, Image } from '../components/UI.jsx';

export default function ProductPhotoUpload({ file, image, preview, onFile, onUrl, onRemove, disabled }) {
  const input = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const select = next => {
    if (!next || disabled) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(next.type) || !next.size || next.size > 5 * 1024 * 1024) {
      setError('Escolha uma imagem JPG, PNG ou WebP de até 5 MB.'); return;
    }
    setError(''); onFile(next);
  };
  return <fieldset className="photo-upload-field" disabled={disabled}>
    <legend>Imagem do equipamento</legend>
    <div className={`device-photo-upload ${dragging ? 'is-dragging' : ''}`}
      onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); select(event.dataTransfer.files[0]); }}>
      {file || image ? <Image className="device-photo-preview" src={preview} alt="Prévia da imagem do equipamento" /> : <span className="device-photo-icon"><ImagePlus size={30} strokeWidth={1.5} /></span>}
      <strong>{file ? file.name : image ? 'Imagem do equipamento selecionada' : 'Adicione uma foto do seu produto'}</strong>
      <p>{file ? `${(file.size / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB · será enviada ao salvar o equipamento` : 'Escolha uma imagem do computador ou celular, ou arraste o arquivo para cá.'}</p>
      <input ref={input} id="equipment-image-upload" name="devicePhoto" type="file" hidden accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp" onChange={event => { select(event.target.files[0]); event.target.value = ''; }} />
      <button type="button" className="button primary" onClick={() => input.current.click()}><UploadCloud size={18} />{file || image ? 'Trocar imagem do dispositivo' : 'Enviar imagem do dispositivo'}</button>
      <small>JPG, PNG ou WebP · até 5 MB</small>
      {(file || image) && <button className="photo-remove" type="button" onClick={() => { setError(''); onRemove(); }}>Remover imagem</button>}
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    <details className="photo-url-option"><summary>Ou usar o link de uma imagem</summary><label>URL da imagem<input name="imageUrl" value={image} maxLength={2000} placeholder="Cole a URL da imagem" onChange={event => { setError(''); onUrl(event.target.value); }} /></label></details>
  </fieldset>;
}
