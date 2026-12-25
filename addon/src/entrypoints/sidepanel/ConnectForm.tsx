import { type FormEvent, useState } from 'react';
import { normalizeAddress } from '@/lib/publish';
import type { ServerSettings } from '@/lib/types';
import { connect, DEFAULT_ADDRESS, forgetServer, saveServer } from './server';

export const message = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

interface Props {
  /** The server connected so far, if any. */
  server: ServerSettings | null;
  onConnected: (server: ServerSettings) => void;
  onCancel: () => void;
  onForgotten: () => void;
}

/** Asks for the server's address and key, checks them, and remembers them. */
export function ConnectForm({ server, onConnected, onCancel, onForgotten }: Props) {
  const [address, setAddress] = useState(server?.url ?? DEFAULT_ADDRESS);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const candidate = { url: normalizeAddress(address), key: key.trim() };
    setBusy(true);
    setProblem(null);
    try {
      await connect(candidate);
      await saveServer(candidate);
      onConnected(candidate);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };

  const forget = () => {
    void forgetServer();
    onForgotten();
  };

  return (
    <form className="stack" onSubmit={submit}>
      <p className="hint">Connect your SiteJanitor server. Its web console shows both values.</p>
      <label className="labelled">
        <span>Server address</span>
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={DEFAULT_ADDRESS} spellCheck={false} required />
      </label>
      <label className="labelled">
        <span>API key</span>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required />
      </label>
      {problem && <p className="error">{problem}</p>}
      <div className="form-buttons">
        <button className="btn primary" disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
        {server && (
          <>
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="linkish danger" onClick={forget}>
              Forget this server
            </button>
          </>
        )}
      </div>
      <p className="hint">Only the recipe is sent: the page address, what to grab and when. Never your cookies or the page itself.</p>
    </form>
  );
}
