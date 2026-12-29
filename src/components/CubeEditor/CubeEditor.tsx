import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  FACE_FACELETS,
  countFaceletColors,
  faceletName,
  isCenterFacelet,
  type Face,
  type FaceletColor,
  type FaceletCube,
} from '../../cube';
import type { ApplyScrambleResult, ScrambleRecord } from '../../hooks/useCubeInput';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard';
import { COLOR_META, COLOR_ORDER, NET_ORDER } from '../../ui/colorScheme';
import { Icon } from '../ui/Icon';
import './CubeEditor.css';

export interface CubeEditorProps {
  colors: FaceletCube;
  selectedColor: FaceletColor;
  scramble: ScrambleRecord | null;
  onSelectColor: (color: FaceletColor) => void;
  onPaintSticker: (index: number, color: FaceletColor) => void;
  onReset: () => void;
  onRandomScramble: () => void;
  onApplyScramble: (text: string) => ApplyScrambleResult;
}

function stickerStyle(color: FaceletColor): CSSProperties {
  return { '--sticker-color': COLOR_META[color].hex } as CSSProperties;
}

export function CubeEditor({
  colors,
  selectedColor,
  scramble,
  onSelectColor,
  onPaintSticker,
  onReset,
  onRandomScramble,
  onApplyScramble,
}: CubeEditorProps) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { copied, copy } = useCopyToClipboard();

  const counts = countFaceletColors(colors);
  const selectedMeta = COLOR_META[selectedColor];

  useEffect(() => {
    if (pasteOpen) textareaRef.current?.focus();
  }, [pasteOpen]);

  function closePastePanel() {
    setPasteOpen(false);
    setPasteError(null);
  }

  function togglePastePanel() {
    if (pasteOpen) {
      closePastePanel();
    } else {
      setPasteOpen(true);
      setPasteError(null);
    }
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = onApplyScramble(pasteText);
    if (result.ok) {
      setPasteOpen(false);
      setPasteText('');
      setPasteError(null);
    } else {
      setPasteError(result.error);
    }
  }

  function handlePasteKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePastePanel();
    }
  }

  return (
    <section className="card editor-card" aria-labelledby="editor-title">
      <header className="card__header">
        <div>
          <p className="eyebrow">Sticker input</p>
          <h2 id="editor-title" className="card__title">
            Cube editor
          </h2>
        </div>
        <p className="card__hint">
          Pick a colour, then click stickers. Centres are fixed.
        </p>
      </header>

      <div className="palette" role="group" aria-label="Colour palette">
        {COLOR_ORDER.map((color) => {
          const meta = COLOR_META[color];
          const selected = color === selectedColor;
          const count = counts[color];
          return (
            <button
              key={color}
              type="button"
              className={`palette__swatch${selected ? ' is-selected' : ''}`}
              aria-pressed={selected}
              aria-label={`Paint ${meta.name} (${color}) — ${meta.faceName} face, ${count} of 9 stickers`}
              onClick={() => onSelectColor(color)}
              data-testid={`palette-${color}`}
            >
              <span
                className="palette__dot"
                style={{ '--swatch-color': meta.hex } as CSSProperties}
                aria-hidden="true"
              />
              <span className="palette__text">
                <span className="palette__name">{meta.name}</span>
                <span className="palette__sub">
                  {color} · {meta.faceName}
                </span>
              </span>
              <span
                className={`palette__count${count > 9 ? ' is-over' : count === 9 ? ' is-complete' : ' is-under'}`}
                aria-label={`${count} of 9`}
              >
                {count}
                <span className="palette__count-total">/9</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="editor-toolbar" role="group" aria-label="Cube input options">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={onReset}
          data-testid="reset-button"
        >
          <Icon name="reset" />
          Reset
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={onRandomScramble}
          data-testid="random-scramble-button"
        >
          <Icon name="shuffle" />
          Random scramble
        </button>
        <button
          type="button"
          className={`btn btn--ghost${pasteOpen ? ' is-active' : ''}`}
          aria-expanded={pasteOpen}
          aria-controls="paste-panel"
          onClick={togglePastePanel}
          data-testid="paste-toggle"
        >
          <Icon name="clipboard" />
          Paste scramble
        </button>
      </div>

      {pasteOpen && (
        <form id="paste-panel" className="paste-panel" onSubmit={handleApply} noValidate>
          <label className="paste-panel__label" htmlFor="scramble-input">
            Scramble notation
          </label>
          <textarea
            id="scramble-input"
            ref={textareaRef}
            className={`paste-panel__input${pasteError ? ' has-error' : ''}`}
            value={pasteText}
            onChange={(event) => {
              setPasteText(event.target.value);
              if (pasteError) setPasteError(null);
            }}
            onKeyDown={handlePasteKeyDown}
            placeholder="R U R' U' F2 L D ..."
            rows={2}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            aria-invalid={pasteError ? true : undefined}
            aria-describedby={pasteError ? 'scramble-error' : 'scramble-notation-hint'}
            data-testid="paste-input"
          />
          {pasteError && (
            <p id="scramble-error" className="form-error" role="alert" data-testid="paste-error">
              <Icon name="alert" size={15} />
              <span>{pasteError}</span>
            </p>
          )}
          <div className="paste-panel__footer">
            <p id="scramble-notation-hint" className="hint">
              Face turns <code>U D L R F B</code>, slices <code>M E S</code>, rotations{' '}
              <code>x y z</code> (<code>'</code> = counter-clockwise, <code>2</code> = half turn).
              Centres stay fixed, so a sequence with odd slice/rotation quarter-turn parity fails
              validation (e.g. a lone <code>M</code>; <code>M2</code> is fine).
            </p>
            <div className="paste-panel__actions">
              <button type="button" className="btn btn--quiet btn--sm" onClick={closePastePanel}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary btn--sm" data-testid="paste-apply">
                Apply scramble
              </button>
            </div>
          </div>
        </form>
      )}

      {scramble && (
        <div className="scramble-strip" data-testid="scramble-strip">
          <span className="scramble-strip__tag">
            {scramble.source === 'random' ? 'Random scramble' : 'Pasted scramble'}
            {scramble.edited && <span className="scramble-strip__edited"> · edited by hand</span>}
          </span>
          <code className="scramble-strip__moves" data-testid="scramble-text">
            {scramble.text}
          </code>
          <button
            type="button"
            className={`icon-btn${copied ? ' is-success' : ''}`}
            onClick={() => {
              void copy(scramble.text);
            }}
            aria-label={copied ? 'Scramble copied' : 'Copy scramble'}
            title={copied ? 'Copied!' : 'Copy scramble'}
            data-testid="copy-scramble"
          >
            <Icon name={copied ? 'check' : 'copy'} size={15} />
          </button>
        </div>
      )}

      <div className="cube-net" role="group" aria-label="Six-face cube editor" data-testid="cube-net">
        {NET_ORDER.map((face) => (
          <FaceBlock
            key={face}
            face={face}
            colors={colors}
            selectedColor={selectedColor}
            onPaintSticker={onPaintSticker}
          />
        ))}
      </div>

      <p className="net-caption">
        Flat net: <strong>U</strong> on top, <strong>D</strong> below,{' '}
        <strong>L F R B</strong> around the sides. Facelet names such as <code>U9</code> or{' '}
        <code>R1</code> in validation messages refer to this layout. Painting with{' '}
        <span className="net-caption__chip">
          <span
            className="net-caption__dot"
            style={{ '--swatch-color': selectedMeta.hex } as CSSProperties}
          />
          {selectedMeta.name}
        </span>{' '}
        selected.
      </p>
    </section>
  );
}

interface FaceBlockProps {
  face: Face;
  colors: FaceletCube;
  selectedColor: FaceletColor;
  onPaintSticker: (index: number, color: FaceletColor) => void;
}

function FaceBlock({ face, colors, selectedColor, onPaintSticker }: FaceBlockProps) {
  const meta = COLOR_META[face];
  return (
    <div
      className="cube-face"
      style={{ gridArea: face.toLowerCase() }}
      role="group"
      aria-label={`${meta.faceName} (${face}) face`}
      data-testid={`face-${face}`}
    >
      <div className="cube-face__label" aria-hidden="true">
        <span className="cube-face__letter">{face}</span>
        <span className="cube-face__name">{meta.faceName}</span>
      </div>
      <div className="cube-face__grid">
        {FACE_FACELETS[face].map((index) => {
          const color = colors[index];
          const colorMeta = COLOR_META[color];
          const style = stickerStyle(color);
          const center = isCenterFacelet(index);

          if (center) {
            return (
              <div
                key={index}
                className="sticker sticker--center"
                style={style}
                role="img"
                aria-label={`Centre sticker ${faceletName(index)}: fixed ${colorMeta.name}`}
                title="Centre stickers are fixed"
                data-testid={`sticker-${index}`}
                data-color={color}
              />
            );
          }

          return (
            <button
              key={index}
              type="button"
              className="sticker"
              style={style}
              aria-label={`Sticker ${faceletName(index)}: ${colorMeta.name}. Click to paint ${COLOR_META[selectedColor].name}.`}
              title={`${faceletName(index)} · ${colorMeta.name}`}
              onClick={() => onPaintSticker(index, selectedColor)}
              data-testid={`sticker-${index}`}
              data-color={color}
            />
          );
        })}
      </div>
    </div>
  );
}
