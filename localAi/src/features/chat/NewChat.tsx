import { go } from '../../App';
import { createChat, useStore } from '../../lib/store';

export function NewChat() {
  const { settings } = useStore();
  const start = (temporary: boolean) => go(`/chat/${createChat(temporary).id}`);
  const ready = settings.models.length > 0;

  return (
    <div className="new-chat">
      <h1>Start a chat</h1>
      {!ready && (
        <p className="banner">
          No models yet. <a href="#/settings">Connect to your LLM server</a> first.
        </p>
      )}
      <div className="new-chat__options">
        <button className="choice" onClick={() => start(false)} disabled={!ready}>
          <strong>Stored chat</strong>
          <span>Saved in this browser until you delete it.</span>
        </button>
        <button className="choice choice--temp" onClick={() => start(true)} disabled={!ready}>
          <strong>Temporary chat</strong>
          <span>Never written to storage. Gone when you reload or close the tab.</span>
        </button>
      </div>
    </div>
  );
}
