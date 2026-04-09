"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import styles from './passap.module.css';

// ============================================================================
// TYPES
// ============================================================================

type ViewState = 'STATUS' | 'PATTERN' | 'DRIVES' | 'FILES' | 'IMAGE_CONFIG';
type PopupState = 'NONE' | 'WARNING' | 'NEEDLE_CONFIG' | 'PATTERN_PREVIEW';
type ImageConfigStep = 'PHOTO' | 'DITHERED';
type PatternMatrix = number[][];

interface Drive {
  name: string;
  path: string;
  description: string;
  size: string;
  isUSB: boolean;
}

interface FileEntry {
  name: string;
  isImage: boolean;
  path: string;
}

// ============================================================================
// LOCALSTORAGE
// ============================================================================

const savePattern = (pattern: PatternMatrix) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('userPatternMatrix', JSON.stringify(pattern));
  }
};

const loadPattern = (): PatternMatrix | null => {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('userPatternMatrix');
    if (stored) {
      try { return JSON.parse(stored); } catch { return null; }
    }
  }
  return null;
};

// ============================================================================
// IMAGE PROCESSING — Floyd-Steinberg dithering (from saebba.ts)
// ============================================================================

function findNearestColor(value: number, colors: number[]): number {
  return colors.reduce((prev, curr) =>
    Math.abs(curr - value) < Math.abs(prev - value) ? curr : prev
  );
}

async function imageToMatrix(
  imageUrl: string, stitches: number, numColors: 1 | 2 | 3 | 4 = 2
): Promise<number[][]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      const rows = Math.round(stitches * (img.height / img.width));
      canvas.width = stitches;
      canvas.height = rows;
      ctx.drawImage(img, 0, 0, stitches, rows);
      const imageData = ctx.getImageData(0, 0, stitches, rows);
      const matrix: number[][] = [];
      for (let y = 0; y < rows; y++) {
        const row: number[] = [];
        for (let x = 0; x < stitches; x++) {
          const i = (y * stitches + x) * 4;
          row.push((0.299 * imageData.data[i] + 0.587 * imageData.data[i + 1] + 0.114 * imageData.data[i + 2]) / 255);
        }
        matrix.push(row);
      }
      const colors = numColors === 1
        ? [0, 1]
        : Array.from({ length: numColors }, (_, i) => i / (numColors - 1));
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < stitches; x++) {
          const oldPixel = matrix[y][x];
          const newPixel = findNearestColor(oldPixel, colors);
          matrix[y][x] = newPixel;
          const err = oldPixel - newPixel;
          if (x + 1 < stitches) matrix[y][x + 1] += err * 7 / 16;
          if (y + 1 < rows) {
            if (x - 1 >= 0) matrix[y + 1][x - 1] += err * 3 / 16;
            matrix[y + 1][x] += err * 5 / 16;
            if (x + 1 < stitches) matrix[y + 1][x + 1] += err * 1 / 16;
          }
        }
      }
      resolve(matrix.map(row =>
        row.map(v => {
          if (numColors === 1) return v === 0 ? 1 : 0;
          const idx = colors.findIndex(c => Math.abs(c - v) < 1e-6);
          return numColors - idx;
        })
      ));
    };
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = imageUrl;
  });
}

// ============================================================================
// DEMO DATA — simulated drives and files for frontend-only mode
// ============================================================================

const DEMO_DRIVES: Drive[] = [
  { name: 'C:', path: 'C:\\', description: 'SKHynix_HFS001TEJ4X112N', size: '953.87 GB', isUSB: false },
];

const DEMO_FILES: Record<string, FileEntry[]> = {
  'C:\\': [
    { name: '$Recycle.Bin', isImage: false, path: 'C:\\$Recycle.Bin' },
    { name: '$WinREAgent', isImage: false, path: 'C:\\$WinREAgent' },
    { name: 'dmb2', isImage: false, path: 'C:\\dmb2' },
    { name: 'EAGLE 9.6.2', isImage: false, path: 'C:\\EAGLE 9.6.2' },
    { name: 'inetpub', isImage: false, path: 'C:\\inetpub' },
    { name: 'nvm4w', isImage: false, path: 'C:\\nvm4w' },
    { name: 'OneDriveTemp', isImage: false, path: 'C:\\OneDriveTemp' },
    { name: 'Users', isImage: false, path: 'C:\\Users' },
  ],
  'C:\\Users': [
    { name: 'Notandi', isImage: false, path: 'C:\\Users\\Notandi' },
  ],
  'C:\\Users\\Notandi': [
    { name: 'Pictures', isImage: false, path: 'C:\\Users\\Notandi\\Pictures' },
    { name: 'Documents', isImage: false, path: 'C:\\Users\\Notandi\\Documents' },
  ],
  'C:\\Users\\Notandi\\Pictures': [
    { name: '1736366743094.png', isImage: true, path: 'C:\\Users\\Notandi\\Pictures\\1736366743094.png' },
    { name: '1761424562265.jpg', isImage: true, path: 'C:\\Users\\Notandi\\Pictures\\1761424562265.jpg' },
    { name: '2025_12_08', isImage: false, path: 'C:\\Users\\Notandi\\Pictures\\2025_12_08' },
    { name: '2025_12_09', isImage: false, path: 'C:\\Users\\Notandi\\Pictures\\2025_12_09' },
    { name: '2025_12_10', isImage: false, path: 'C:\\Users\\Notandi\\Pictures\\2025_12_10' },
    { name: '2025_12_16', isImage: false, path: 'C:\\Users\\Notandi\\Pictures\\2025_12_16' },
    { name: '2025_12_17', isImage: false, path: 'C:\\Users\\Notandi\\Pictures\\2025_12_17' },
  ],
};

function getParentPath(p: string): string | null {
  const parts = p.replace(/\\$/, '').split('\\');
  if (parts.length <= 1) return null;
  return parts.slice(0, -1).join('\\');
}

function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function PassapKiosk() {
  const [view, setView] = useState<ViewState>('STATUS');
  const [popup, setPopup] = useState<PopupState>('NONE');
  const [currentLine, setCurrentLine] = useState(0);
  const [patternMatrix, setPatternMatrix] = useState<PatternMatrix | null>(null);
  const [motorRunning, setMotorRunning] = useState(false);
  const [needleStart, setNeedleStart] = useState(-40);
  const [selectedImageUrl, setSelectedImageUrl] = useState('');
  const [numColors, setNumColors] = useState<1 | 2 | 3 | 4>(2);
  const [currentPath, setCurrentPath] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = loadPattern();
    if (stored) setPatternMatrix(stored);
  }, []);

  const totalLines = patternMatrix?.length || 0;

  const handleImageSelected = useCallback((url: string, path: string) => {
    setSelectedImageUrl(url);
    setCurrentPath(path);
    setView('IMAGE_CONFIG');
  }, []);

  const handlePatternCreated = useCallback((pattern: PatternMatrix, width: number, colors: 1 | 2 | 3 | 4) => {
    savePattern(pattern);
    setPatternMatrix(pattern);
    setCurrentLine(0);
    setNeedleStart(-Math.floor(width / 2));
    setNumColors(colors);
  }, []);

  return (
    <div className={styles.passapRootScope}>
      {/* Hidden file input for local image upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const url = URL.createObjectURL(file);
            handleImageSelected(url, file.name);
          }
        }}
      />

      {view === 'STATUS' && (
        <StatusView
          setView={setView}
          currentLine={currentLine}
          setCurrentLine={setCurrentLine}
          totalLines={totalLines}
          patternMatrix={patternMatrix}
          setPopup={setPopup}
          motorRunning={motorRunning}
          setMotorRunning={setMotorRunning}
          needleStart={needleStart}
        />
      )}

      {view === 'PATTERN' && (
        <PatternView
          setView={setView}
          setPatternMatrix={setPatternMatrix}
          fileInputRef={fileInputRef}
        />
      )}

      {view === 'DRIVES' && (
        <DrivesView
          setView={setView}
          setCurrentPath={setCurrentPath}
          fileInputRef={fileInputRef}
        />
      )}

      {view === 'FILES' && (
        <FilesView
          setView={setView}
          currentPath={currentPath}
          setCurrentPath={setCurrentPath}
          onImageSelected={handleImageSelected}
        />
      )}

      {view === 'IMAGE_CONFIG' && (
        <ImageConfigView
          imageUrl={selectedImageUrl}
          currentPath={currentPath}
          setView={setView}
          setCurrentPath={setCurrentPath}
          onPatternCreated={handlePatternCreated}
          setPopup={setPopup}
          fileInputRef={fileInputRef}
        />
      )}

      {/* Popups overlay */}
      {popup === 'WARNING' && (
        <WarningPopup
          onClose={() => { setPopup('NONE'); setView('STATUS'); }}
          onContinue={() => setPopup('NEEDLE_CONFIG')}
        />
      )}

      {popup === 'NEEDLE_CONFIG' && patternMatrix && (
        <NeedleConfigPopup
          needleStart={needleStart}
          setNeedleStart={setNeedleStart}
          patternMatrix={patternMatrix}
          numColors={numColors}
          onClose={() => { setPopup('NONE'); setView('STATUS'); }}
          onSubmit={() => { setPopup('NONE'); setView('STATUS'); }}
        />
      )}

      {popup === 'PATTERN_PREVIEW' && patternMatrix && (
        <PatternPreviewPopup
          pattern={patternMatrix}
          onClose={() => setPopup('NONE')}
        />
      )}
    </div>
  );
}

// ============================================================================
// STATUS VIEW — matches screenshot image.jpg / image-10.jpg
// ============================================================================

function StatusView({
  setView, currentLine, setCurrentLine, totalLines, patternMatrix,
  setPopup, motorRunning, setMotorRunning, needleStart
}: {
  setView: (v: ViewState) => void;
  currentLine: number;
  setCurrentLine: (n: number) => void;
  totalLines: number;
  patternMatrix: PatternMatrix | null;
  setPopup: (p: PopupState) => void;
  motorRunning: boolean;
  setMotorRunning: (b: boolean) => void;
  needleStart: number;
}) {
  const [inputValue, setInputValue] = useState(currentLine + 1);
  useEffect(() => { setInputValue(currentLine + 1); }, [currentLine]);

  return (
    <div className={styles.grid}>
      {/* Row 1: Snúa, Info/Error, Motor */}
      <div className={styles.switch}>
        <button className={`${styles.button} ${styles.buttonChange}`}>
          <span className={styles.h2}>Snúa</span>
          <span>↔</span>
        </button>
      </div>

      <div className={`${styles.info} ${styles.borderItem}`} style={{ gridColumn: '3', gridRow: '1' }}>
        <div className={styles.button} style={{ background: 'transparent', border: 'none', outline: 'none' }}>
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Info/Error</span>
          <div style={{ display: 'flex', gap: '2px', justifyContent: 'center' }}>
            <span>✅</span><span>⛔</span>
          </div>
        </div>
      </div>

      <div className={styles.stop}>
        <button
          className={`${styles.button} ${styles.buttonGo}`}
          onClick={() => setMotorRunning(!motorRunning)}
        >
          <span className={styles.h2}>Motor</span>
          <span>❚❚/▶</span>
        </button>
      </div>

      {/* Row 2-3: Pattern table + "Skoða Vistað Munstur" */}
      <div style={{
        gridColumn: '5', gridRow: '2/4', width: '50%', height: '50%',
        marginRight: '-4rem', zIndex: 69, alignSelf: 'center', justifySelf: 'center'
      }}>
        <button
          className={`${styles.button} ${styles.buttonChange}`}
          onClick={() => patternMatrix && setPopup('PATTERN_PREVIEW')}
          style={{ fontSize: '0.7rem', fontWeight: 400, padding: '0.25em' }}
        >
          Skoða Vistað Munstur
        </button>
      </div>

      <PatternTable currentLine={currentLine} pattern={patternMatrix} needleStart={needleStart} />

      {/* Row 4: Pattern + counter */}
      <div className={`${styles.pattern} ${styles.borderItem}`}>
        <div
          className={styles.button}
          style={{ background: 'transparent', border: 'none', outline: 'none', cursor: 'pointer' }}
          onClick={() => setView('PATTERN')}
        >
          <span className={styles.h2}>Pattern</span>
          <span className={styles.p}>Velja,Eyða,Breyta</span>
        </div>
      </div>

      <div className={styles.counter}>
        <button
          type="button"
          onClick={() => { const v = Math.max(1, inputValue - 1); setInputValue(v); }}
          className={styles.button}
          style={{ height: '100%', fontSize: '2rem' }}
        >-</button>
        <button
          type="button"
          onClick={() => { const v = Math.min(totalLines || 1, inputValue + 1); setInputValue(v); }}
          className={styles.button}
          style={{ height: '100%', fontSize: '2rem' }}
        >+</button>
        <input
          type="number"
          min="1"
          step="1"
          max={totalLines || 1}
          value={inputValue}
          onChange={(e) => setInputValue(parseInt(e.target.value) || 1)}
          style={{
            width: '80px', fontSize: '2rem', paddingRight: 0, paddingLeft: '1rem',
            textAlign: 'center', borderRadius: '16px', border: '1px solid black'
          }}
          placeholder="0"
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gridTemplateRows: '1em 1fr' }}>
          <p style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
            Lína:<strong>{currentLine + 1}/{totalLines}</strong>
          </p>
          <button
            className={`${styles.buttonChange} ${styles.button}`}
            style={{ fontSize: '1rem' }}
            onClick={() => setCurrentLine(Math.max(0, Math.min(totalLines - 1, inputValue - 1)))}
          >Breyta</button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PATTERN TABLE — rows 2-3 of STATUS view
// ============================================================================

function PatternTable({ currentLine, pattern, needleStart }: {
  currentLine: number; pattern: PatternMatrix | null; needleStart: number;
}) {
  if (!pattern || pattern.length === 0) {
    return (
      <table className={styles.taflann} style={{ gridRow: '2/4', maxHeight: '160px' }}>
        <thead></thead>
        <tbody className={styles.munstur}>
          <tr style={{ display: 'block', padding: '3em 0' }}>
            <td style={{ textAlign: 'center', fontStyle: 'italic', opacity: 0.8, width: '100%', display: 'block' }}>
              Ekkert munstur í vinnslu.
            </td>
          </tr>
        </tbody>
      </table>
    );
  }

  const visibleRows = 7;
  const width = pattern[0]?.length || 0;
  const needleEnd = needleStart + width;
  const centerIdx = 3;
  const startIdx = currentLine - centerIdx;

  return (
    <>
      <div style={{
        gridRow: '2', gridColumn: '1/6',
        display: 'flex', justifyContent: 'space-between',
        padding: '0 2em 0 0.5rem', fontSize: '0.75rem', height: '16px', alignItems: 'center',
        width: '100%'
      }}>
        <span>nr&ensp;{needleStart}</span>
        <span>{needleEnd - 1}</span>
      </div>
      <table className={styles.taflann} style={{ gridRow: '2/4', maxHeight: '160px', marginTop: '16px' }}>
        <thead></thead>
        <tbody className={styles.munstur}>
          {Array.from({ length: visibleRows }).map((_, i) => {
            const rowIdx = startIdx + i;
            const rowData = (rowIdx >= 0 && rowIdx < pattern.length) ? pattern[rowIdx] : null;
            const cls = [styles[`gridrow${i + 1}`]];
            if (i === centerIdx + 1) cls.push(styles.mark);

            if (!rowData) {
              return <tr key={i} className={cls.join(' ')}><th></th></tr>;
            }

            return (
              <tr key={i} className={cls.join(' ')}>
                <th style={{ minWidth: '2em', fontSize: '0.75rem' }}>{rowIdx + 1}</th>
                {rowData.map((val, idx) => (
                  <td key={idx} className={val > 0 ? styles.activeNeedle : styles.inactiveNeedle}></td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

// ============================================================================
// PATTERN VIEW — matches image-2.jpg
// ============================================================================

function PatternView({ setView, setPatternMatrix, fileInputRef }: {
  setView: (v: ViewState) => void;
  setPatternMatrix: (p: PatternMatrix | null) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className={styles.grid}>
      <div className={styles.borderItem} style={{ gridRow: '1', gridColumn: '1' }}>
        <button
          className={styles.button}
          style={{ background: 'transparent', border: 'none', outline: 'none' }}
          onClick={() => setView('STATUS')}
        >
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Til baka</span>
          <span>🏡</span>
        </button>
      </div>

      <div className={styles.borderItem} style={{ gridColumn: '5', gridRow: '1' }}>
        <div className={styles.button} style={{ background: 'transparent', border: 'none', outline: 'none' }}>
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Info/Error</span>
          <div style={{ display: 'flex', gap: '2px', justifyContent: 'center' }}>
            <span>✅</span><span>⛔</span>
          </div>
        </div>
      </div>

      <button
        className={styles.button}
        onClick={() => setView('DRIVES')}
        style={{ gridRow: '2', gridColumn: '1/6', fontSize: '1rem' }}
      >
        💾 Velja mynd af drifi eða USB lykli
      </button>

      <div style={{ gridRow: '3', gridColumn: '1/6', fontSize: '1rem', alignSelf: 'center' }}>
        Velja munstur úr gagnagrunni
      </div>

      <div style={{
        gridRow: '4', gridColumn: '1/6', width: '100%',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem',
        padding: '0 1rem'
      }}>
        <p style={{ fontSize: '0.875rem', alignSelf: 'flex-start' }}>
          Fjöldi munstra: <span>Ekkert gildi</span>
        </p>
        <button
          className={`${styles.button} ${styles.buttonStopp}`}
          style={{ height: 'auto', padding: '0.5em 1em' }}
          onClick={() => {
            if (confirm('Ertu viss um að þú viljir eyða núverandi munstri?')) {
              localStorage.removeItem('userPatternMatrix');
              setPatternMatrix(null);
            }
          }}
        >
          <span className={styles.h2} style={{ color: '#000' }}>Eyða 1 Munstri 🗑️</span>
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// DRIVES VIEW — matches image-3.jpg
// ============================================================================

function DrivesView({ setView, setCurrentPath, fileInputRef }: {
  setView: (v: ViewState) => void;
  setCurrentPath: (p: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className={styles.grid}>
      <div className={styles.borderItem} style={{ gridRow: '1', gridColumn: '1' }}>
        <button
          className={styles.button}
          style={{ background: 'transparent', border: 'none', outline: 'none' }}
          onClick={() => setView('PATTERN')}
        >
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Til baka</span>
          <span>🏡</span>
        </button>
      </div>

      <div className={styles.borderItem} style={{ gridColumn: '5', gridRow: '1' }}>
        <div className={styles.button} style={{ background: 'transparent', border: 'none', outline: 'none' }}>
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Info/Error</span>
          <div style={{ display: 'flex', gap: '2px', justifyContent: 'center' }}>
            <span>✅</span><span>⛔</span>
          </div>
        </div>
      </div>

      {/* Upload button for local image */}
      <button
        className={styles.button}
        style={{ gridRow: '1', gridColumn: '3', fontSize: '0.75rem' }}
        onClick={() => fileInputRef.current?.click()}
      >
        📤 Hlaða upp mynd
      </button>

      <ol className={styles.fileList}>
        {DEMO_DRIVES.map((drive, i) => (
          <li key={i}>
            <button
              className={styles.button}
              style={{ fontSize: '0.875rem', height: 'auto', padding: '0.75em 1em' }}
              onClick={() => { setCurrentPath(drive.path); setView('FILES'); }}
            >
              {drive.path} 💾 {drive.description} {drive.size}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ============================================================================
// FILES VIEW — matches image-4.jpg, image-5.jpg
// ============================================================================

function FilesView({ setView, currentPath, setCurrentPath, onImageSelected }: {
  setView: (v: ViewState) => void;
  currentPath: string;
  setCurrentPath: (p: string) => void;
  onImageSelected: (url: string, path: string) => void;
}) {
  const files = DEMO_FILES[currentPath] || [];
  const parentPath = getParentPath(currentPath);

  return (
    <div className={styles.grid}>
      <div className={styles.borderItem} style={{ gridRow: '1', gridColumn: '1' }}>
        <button
          className={styles.button}
          style={{ background: 'transparent', border: 'none', outline: 'none' }}
          onClick={() => setView('PATTERN')}
        >
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Til baka</span>
          <span>🏡</span>
        </button>
      </div>

      {parentPath ? (
        <button
          className={`${styles.button} ${styles.borderItem}`}
          style={{ gridRow: '1', gridColumn: '3', fontSize: '0.6rem', padding: '0.25em' }}
          onClick={() => {
            if (parentPath === null || !DEMO_FILES[parentPath]) {
              setView('DRIVES');
            } else {
              setCurrentPath(parentPath);
            }
          }}
        >
          👈 Til baka í<br />📁: {parentPath}
        </button>
      ) : (
        <button
          className={`${styles.button} ${styles.borderItem}`}
          style={{ gridRow: '1', gridColumn: '3', fontSize: '0.65rem', padding: '0.25em' }}
          onClick={() => setView('DRIVES')}
        >
          👈 Til baka í lista af drifum 💾
        </button>
      )}

      <div className={styles.borderItem} style={{ gridColumn: '5', gridRow: '1' }}>
        <div className={styles.button} style={{ background: 'transparent', border: 'none', outline: 'none' }}>
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Info/Error</span>
          <div style={{ display: 'flex', gap: '2px', justifyContent: 'center' }}>
            <span>✅</span><span>⛔</span>
          </div>
        </div>
      </div>

      <ol className={styles.fileList}>
        {files.length === 0 ? (
          <li>
            <button
              className={styles.button}
              style={{ height: 'auto', padding: '0.75em' }}
              onClick={() => parentPath ? setCurrentPath(parentPath) : setView('DRIVES')}
            >
              Engar myndir eða möppur, smelltu hér til að fara 👈 til baka
            </button>
          </li>
        ) : files.map((file, i) => (
          <li key={i}>
            <button
              className={styles.button}
              style={{ fontSize: '0.875rem', height: 'auto', padding: '0.5em 1em' }}
              onClick={() => {
                if (file.isImage) {
                  // In demo mode, use a placeholder image
                  onImageSelected(
                    'data:image/svg+xml,' + encodeURIComponent(
                      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect fill="#ddd" width="200" height="200"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-size="14" fill="#333">${file.name}</text></svg>`
                    ),
                    currentPath
                  );
                } else {
                  setCurrentPath(file.path);
                }
              }}
            >
              {file.name} {file.isImage ? '🖼️' : '📁'}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ============================================================================
// IMAGE CONFIG VIEW — matches image-6.jpg, image-7.jpg
// ============================================================================

function ImageConfigView({ imageUrl, currentPath, setView, setCurrentPath, onPatternCreated, setPopup, fileInputRef }: {
  imageUrl: string;
  currentPath: string;
  setView: (v: ViewState) => void;
  setCurrentPath: (p: string) => void;
  onPatternCreated: (pattern: PatternMatrix, width: number, colors: 1 | 2 | 3 | 4) => void;
  setPopup: (p: PopupState) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [step, setStep] = useState<ImageConfigStep>('PHOTO');
  const [numColors, setNumColors] = useState<1 | 2 | 3 | 4>(2);
  const [colors, setColors] = useState(['#FFFFFF', '#000000', '#6D86E3', '#E3C46D']);
  const [width, setWidth] = useState(42);
  const [generatedPattern, setGeneratedPattern] = useState<PatternMatrix | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const pattern = await imageToMatrix(imageUrl, width, numColors);
      setGeneratedPattern(pattern);
      setStep('DITHERED');
    } catch (error) {
      console.error('Failed to generate pattern:', error);
      alert('Villa við að búa til munstur');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCreatePattern = () => {
    if (generatedPattern) {
      onPatternCreated(generatedPattern, width, numColors);
      setPopup('WARNING');
    }
  };

  const colorPalette: Record<number, string> = { 0: 'transparent' };
  colors.forEach((c, i) => { colorPalette[i + 1] = c; });

  return (
    <div className={styles.grid}>
      {/* Row 1: Til baka, folder path, Gera munstur (if dithered) */}
      <div className={styles.borderItem} style={{ gridRow: '1', gridColumn: '1' }}>
        <button
          className={styles.button}
          style={{ background: 'transparent', border: 'none', outline: 'none' }}
          onClick={() => setView('PATTERN')}
        >
          <span style={{ fontWeight: 700, fontSize: '20px' }}>Til baka</span>
          <span>🏡</span>
        </button>
      </div>

      <div style={{
        gridColumn: '3', gridRow: '1', fontSize: '0.6rem',
        alignSelf: 'center', padding: '0.25rem', textAlign: 'center'
      }}>
        <button
          className={`${styles.button}`}
          style={{ fontSize: '0.6rem', padding: '0.25em' }}
          onClick={() => {
            if (currentPath && DEMO_FILES[currentPath]) {
              setView('FILES');
            } else {
              setView('DRIVES');
            }
          }}
        >
          👈 Til baka í<br />📁: {currentPath || 'C:\\Users\\Notandi\\Pictures\\'}
        </button>
      </div>

      {step === 'DITHERED' && (
        <button
          className={`${styles.button} ${styles.buttonGo}`}
          onClick={handleCreatePattern}
          style={{ gridRow: '1', gridColumn: '5', fontSize: '0.875rem' }}
        >
          😎 Gera munstur
        </button>
      )}

      {/* Row 2-3: Color pickers + color inputs + image preview */}
      <div className={styles.borderItem} style={{
        gridRow: '2/4', gridColumn: '1/6',
        display: 'grid', gridTemplateColumns: '60px 60px 1fr',
        maxHeight: '160px', padding: 0, overflow: 'hidden'
      }}>
        {/* Column 1: Number of colors radio buttons */}
        <div className={styles.formContainer} style={{
          width: '60px', display: 'grid', gridTemplateRows: 'repeat(4, 40px)'
        }}>
          {([1, 2, 3, 4] as const).map(num => (
            <React.Fragment key={num}>
              <input
                type="radio"
                id={`plan-${num}-color`}
                name="litir"
                value={num}
                checked={numColors === num}
                onChange={() => setNumColors(num)}
                className={styles.radioInputs}
              />
              <label
                htmlFor={`plan-${num}-color`}
                className={`${styles.button} ${styles.borderItem}`}
                style={{ borderRadius: 0, fontSize: '0.75rem', padding: '0.25em' }}
              >
                {num} lit{num > 1 ? 'ir' : 'ur'}
              </label>
            </React.Fragment>
          ))}
        </div>

        {/* Column 2: Color pickers */}
        <div style={{
          width: '60px', display: 'grid', gridTemplateRows: 'repeat(4, 40px)',
          placeItems: 'center'
        }}>
          {[0, 1, 2, 3].map(idx => (
            <input
              key={idx}
              type="color"
              value={colors[idx]}
              onChange={(e) => {
                const newC = [...colors];
                newC[idx] = e.target.value;
                setColors(newC);
              }}
              style={{ height: '100%', width: '100%', border: 'none', padding: 0, margin: 0, cursor: 'pointer' }}
            />
          ))}
        </div>

        {/* Column 3: Image/Pattern preview */}
        <div style={{
          display: 'grid', placeItems: 'center',
          backgroundColor: '#fff', overflow: 'auto', maxHeight: '160px'
        }}>
          {step === 'PHOTO' ? (
            <img
              src={imageUrl}
              alt="Myndin sem þú valdir"
              style={{ objectFit: 'contain', maxWidth: '358px', maxHeight: '158px' }}
            />
          ) : (
            generatedPattern && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${generatedPattern[0]?.length || 0}, 2px)`,
                gap: 0,
                maxHeight: '158px',
                overflow: 'auto'
              }}>
                {generatedPattern.flat().map((val, idx) => (
                  <div key={idx} style={{
                    width: '2px', height: '2px',
                    backgroundColor: colorPalette[val] || 'transparent'
                  }} />
                ))}
              </div>
            )
          )}
        </div>
      </div>

      {/* Row 4: -/+ buttons, width input, generate button */}
      <div style={{
        gridRow: '4', gridColumn: '1/6',
        display: 'grid', gridTemplateColumns: '80px 80px 160px 160px',
        gap: 0, height: '100%'
      }}>
        <button
          className={`${styles.button} ${styles.uppDown}`}
          style={{ height: '100%', fontSize: '32px' }}
          onClick={() => setWidth(Math.max(1, width - 1))}
        >-</button>
        <button
          className={`${styles.button} ${styles.uppDown}`}
          style={{ height: '100%', fontSize: '32px' }}
          onClick={() => setWidth(Math.min(179, width + 1))}
        >+</button>

        <div className={styles.inputWithUnit}>
          <input
            type="number"
            min="1"
            max="179"
            value={width}
            onChange={(e) => setWidth(parseInt(e.target.value) || 42)}
            style={{
              textAlign: 'center', fontSize: '64px', padding: 0,
              gridRow: 1, gridColumn: 1,
              border: '1px solid black', borderRadius: '16px'
            }}
          />
          <span className={styles.unitLabel}>nálar</span>
        </div>

        {step === 'PHOTO' ? (
          <button
            className={`${styles.button} ${styles.buttonGo}`}
            onClick={handleGenerate}
            disabled={isGenerating}
          >
            {isGenerating ? 'Vinnsla...' : 'Búa til munstur 🤔?'}
          </button>
        ) : (
          <button
            className={`${styles.button} ${styles.buttonChange}`}
            onClick={() => setStep('PHOTO')}
            style={{ fontSize: '1rem' }}
          >
            🤔 Breyta munstri??
          </button>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// WARNING POPUP — matches image-8.jpg
// ============================================================================

function WarningPopup({ onClose, onContinue }: { onClose: () => void; onContinue: () => void }) {
  return (
    <div className={styles.popupCover}>
      <div onClick={onClose} style={{
        position: 'absolute', inset: 0,
        backgroundColor: 'transparent', zIndex: 98
      }} />
      <div className={`${styles.borderItem} ${styles.popup}`} style={{ maxWidth: '80%', maxHeight: '80%' }}>
        <button
          className={`${styles.button} ${styles.buttonStopp}`}
          onClick={onClose}
          style={{
            fontSize: '32px', gridRow: 1, gridColumn: 1,
            maxWidth: '100%', maxHeight: '100%', color: '#000'
          }}
        >✖</button>

        <h2 style={{ gridRow: 1, gridColumn: 2, color: '#000', textAlign: 'center', alignSelf: 'center' }}>
          Athugið! 🧐
        </h2>

        <button
          className={`${styles.button} ${styles.buttonGo}`}
          onClick={onContinue}
          style={{
            fontSize: '32px', gridColumn: 3, gridRow: 1,
            maxWidth: '100%', maxHeight: '100%', color: '#000'
          }}
        >👉</button>

        <ol style={{
          color: '#000', gridRow: '2/4', gridColumn: '1/4',
          listStyleType: 'decimal', padding: '0 1em',
          listStylePosition: 'inside', gap: '0.25em',
          textAlign: 'start', fontSize: '0.8rem', lineHeight: 1.5,
          overflow: 'auto'
        }}>
          <li style={{ color: '#000' }}>Var sleði í upphafsstöðu þegar arduino fékk straum?</li>
          <li style={{ color: '#000' }}>
            Er ég tengdur Arduino? <strong style={{ color: '#000' }}>Ef ekki:</strong>
            <ol style={{ listStyleType: 'lower-alpha', textAlign: 'center', paddingLeft: '1em' }}>
              <li style={{ color: '#000' }}>Setja sleða á byrjunar reit</li>
              <li style={{ color: '#000' }}>Tengjast Arduino.</li>
            </ol>
          </li>
          <li style={{ color: '#000' }}>
            Er mótorinn stilltur á áttina til hægri? <strong style={{ color: '#000' }}>Ef ekki:</strong>
            <ol style={{ listStyleType: 'lower-alpha', textAlign: 'center', paddingLeft: '1em' }}>
              <li style={{ color: '#000' }}>Vinsamlegast snúðu um átt</li>
            </ol>
          </li>
          <li style={{ color: '#000' }}>
            Þú ert að fara að stilla upphafsnál og byrja að prjóna
            <ol style={{ listStyleType: 'lower-alpha', textAlign: 'center', paddingLeft: '1em' }}>
              <li style={{ color: '#000' }}><strong style={{ color: '#000' }}>Ertu tilbúin?</strong></li>
            </ol>
          </li>
        </ol>
      </div>
    </div>
  );
}

// ============================================================================
// NEEDLE CONFIG POPUP — matches image-9.jpg
// ============================================================================

function NeedleConfigPopup({ needleStart, setNeedleStart, patternMatrix, numColors, onClose, onSubmit }: {
  needleStart: number;
  setNeedleStart: (n: number) => void;
  patternMatrix: PatternMatrix;
  numColors: number;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const height = patternMatrix.length;
  const width = patternMatrix[0]?.length || 0;
  const min = -90;
  const max = 89 - width;

  return (
    <div className={styles.popupCover}>
      <div onClick={onClose} style={{
        position: 'absolute', inset: 0,
        backgroundColor: 'transparent', zIndex: 98
      }} />
      <div className={`${styles.borderItem} ${styles.popup}`} style={{
        maxWidth: '80%', maxHeight: '80%',
        gridTemplateColumns: 'repeat(3, 1fr)',
        gridTemplateRows: 'auto auto auto'
      }}>
        {/* Row 1: close, title, back */}
        <button
          className={`${styles.button} ${styles.buttonStopp}`}
          onClick={onClose}
          style={{
            fontSize: '32px', gridRow: 1, gridColumn: 1,
            maxWidth: '100%', maxHeight: '100%', color: '#000'
          }}
        >✖</button>

        <div style={{ gridRow: 1, gridColumn: 2, textAlign: 'center', alignSelf: 'center' }}>
          <h2 style={{ color: '#000', fontSize: '1.1rem' }}>
            Prjónum! 🏇🏻🧶
            <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>🏇🏻</span>
          </h2>
          <p style={{ color: '#000', fontSize: '0.75rem', marginTop: '0.25em' }}>Veldu fyrstu nál:</p>
        </div>

        <button
          className={`${styles.button} ${styles.buttonChange}`}
          onClick={onClose}
          style={{
            fontSize: '32px', gridColumn: 3, gridRow: 1,
            maxWidth: '100%', maxHeight: '100%', color: '#000'
          }}
        >👈</button>

        {/* Row 2: needle controls */}
        <div style={{
          gridColumn: '1/4', gridRow: 2,
          display: 'grid', gridTemplateColumns: '64px 64px 128px 64px 64px',
          gap: 0, width: '100%', height: '100%'
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <span style={{ fontSize: '0.65rem', color: '#000' }}>{min}</span>
            <button
              className={styles.button}
              style={{ fontSize: '1.5rem', padding: 0, height: '100%' }}
              onClick={() => setNeedleStart(Math.max(min, needleStart - 10))}
            >10</button>
          </div>
          <button
            className={styles.button}
            style={{ fontSize: '1.5rem', padding: 0, marginTop: 'auto' }}
            onClick={() => setNeedleStart(Math.max(min, needleStart - 1))}
          >-1</button>
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
          }}>
            <input
              type="number"
              min={min}
              max={max}
              value={needleStart}
              onChange={(e) => setNeedleStart(parseInt(e.target.value) || 0)}
              style={{
                textAlign: 'center', fontSize: '48px', padding: 0,
                width: '100%', height: '100%',
                border: '1px solid black', borderRadius: '16px'
              }}
            />
          </div>
          <button
            className={styles.button}
            style={{ fontSize: '1.5rem', padding: 0, marginTop: 'auto' }}
            onClick={() => setNeedleStart(Math.min(max, needleStart + 1))}
          >+1</button>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <span style={{ fontSize: '0.65rem', color: '#000' }}>{max}</span>
            <button
              className={styles.button}
              style={{ fontSize: '1.5rem', padding: 0, height: '100%' }}
              onClick={() => setNeedleStart(Math.min(max, needleStart + 10))}
            >10</button>
          </div>
        </div>

        {/* Row 3: info + start button */}
        <div style={{
          gridColumn: '1/4', gridRow: 3,
          display: 'grid', gridTemplateColumns: '128px 1fr 128px',
          gap: 0, width: '100%', padding: '0 0.5em'
        }}>
          <ul style={{
            textAlign: 'left', paddingLeft: '1.25em',
            fontSize: '0.7rem', color: '#000', listStyleType: 'disc'
          }}>
            <li style={{ listStyleType: 'none', marginLeft: '-1em', color: '#000' }}>Munstur:</li>
            <li style={{ color: '#000' }}>Hæð: {height}</li>
            <li style={{ color: '#000' }}>Breidd: {width}</li>
            <li style={{ color: '#000' }}>Fjöldi lita: {numColors}</li>
          </ul>

          <button
            className={`${styles.button} ${styles.buttonGo}`}
            onClick={onSubmit}
            style={{ fontSize: '1.25rem', padding: '0.25em' }}
          >
            Byrja! 🚀
          </button>

          <div style={{
            display: 'flex', gap: '2px', justifyContent: 'center',
            alignItems: 'center', fontSize: '1rem'
          }}>
            <span>✅</span><span>⛔</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PATTERN PREVIEW POPUP — stored pattern viewer
// ============================================================================

function PatternPreviewPopup({ pattern, onClose }: { pattern: PatternMatrix; onClose: () => void }) {
  const [pixelSize, setPixelSize] = useState(2);
  const colorPalette: Record<number, string> = { 0: 'transparent', 1: '#000000', 2: '#6D86E3', 3: '#E3C46D', 4: '#FFFFFF' };

  return (
    <div className={styles.popupCover}>
      <div onClick={onClose} style={{
        position: 'absolute', inset: 0,
        backgroundColor: 'transparent', zIndex: 98
      }} />
      <div className={`${styles.borderItem} ${styles.popup}`} style={{
        maxWidth: '80%', maxHeight: '80%',
        gridTemplateColumns: '1fr',
        gridTemplateRows: '2.5rem 1fr'
      }}>
        <div style={{
          display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
          gridRow: 1, width: '100%', maxHeight: '2.5rem', gap: '0.5em'
        }}>
          <button
            className={`${styles.button} ${styles.buttonStopp}`}
            onClick={onClose}
            style={{ fontSize: '1.5rem', padding: 0, maxHeight: '2.5rem' }}
          >✖</button>
          <h2 style={{ color: '#000', alignSelf: 'center', textAlign: 'center', fontSize: '1rem' }}>Vistað Munstur</h2>
          <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'center', alignItems: 'center' }}>
            <button
              className={styles.button}
              onClick={() => pixelSize > 1 && setPixelSize(pixelSize - 1)}
              style={{ width: '35px', height: '35px', padding: 0, fontSize: '1.5rem' }}
            >-</button>
            <button
              className={styles.button}
              onClick={() => setPixelSize(pixelSize + 1)}
              style={{ width: '35px', height: '35px', padding: 0, fontSize: '1.5rem' }}
            >+</button>
          </div>
        </div>
        <div style={{
          gridRow: 2, overflow: 'auto', border: '1px solid #1d481d',
          borderRadius: '8px', backgroundColor: '#fff', margin: '0 0.5em 0.5em'
        }}>
          <div style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${pattern[0]?.length || 0}, ${pixelSize}px)`,
            gap: 0, width: 'fit-content'
          }}>
            {pattern.flat().map((colorIndex, idx) => (
              <div key={idx} style={{
                width: `${pixelSize}px`, height: `${pixelSize}px`,
                backgroundColor: colorPalette[colorIndex] || 'transparent'
              }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
