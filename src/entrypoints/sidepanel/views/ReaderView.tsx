interface ReaderViewProps {
  setupComplete: boolean;
  onOpenSettings: () => void;
}

export function ReaderView({ setupComplete, onOpenSettings }: ReaderViewProps) {
  return (
    <section className="view">
      {!setupComplete && (
        <div className="notice">
          <p>Add an API key and a model before reading.</p>
          <button type="button" className="button" onClick={onOpenSettings}>
            Open settings
          </button>
        </div>
      )}
      <p className="placeholder">
        Open an article, then read it here at your level. Page reading arrives in the next step.
      </p>
    </section>
  );
}
