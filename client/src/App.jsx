import { useCallback, useEffect, useState } from 'react';
import { fetchCurrentUser, logoutUser } from './api/auth.js';
import { clearStoredToken, getStoredToken, setStoredToken } from './api/http.js';
import { AuthForm } from './components/AuthForm.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { Workspace } from './components/Workspace.jsx';

function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [activeView, setActiveView] = useState('workspace');
  const [activeProject, setActiveProject] = useState(null);
  const [taskRefreshKey, setTaskRefreshKey] = useState(0);

  const handleTasksMutated = useCallback(() => {
    setTaskRefreshKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      const token = getStoredToken();
      if (!token) {
        if (active) setCheckingSession(false);
        return;
      }

      try {
        const data = await fetchCurrentUser();
        if (active) {
          setUser(data.user);
        }
      } catch (err) {
        if (active) {
          if (err.status === 401) {
            clearStoredToken();
          } else {
            setSessionError(err.message || 'Could not verify your session.');
          }
        }
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, []);

  function handleAuthenticated(token, nextUser) {
    setStoredToken(token);
    setSessionError('');
    setUser(nextUser);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logoutUser();
    } catch {
      // Clear local token even if the request fails
    } finally {
      clearStoredToken();
      setUser(null);
      setActiveView('workspace');
      setActiveProject(null);
      setSessionError('');
      setLoggingOut(false);
    }
  }

  return (
    <div className="page-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-group">
            <span className="brand-title">Project Manager Assistant</span>
            <span className="brand-subtitle">Paper planner for tasks</span>
          </div>

          {user && (
            <div className="top-bar-user">
              <nav className="nav-pills" aria-label="Main navigation">
                <button
                  type="button"
                  className={`nav-pill ${activeView === 'workspace' ? 'active' : ''}`}
                  onClick={() => setActiveView('workspace')}
                >
                  Projects & Tasks
                </button>
                <button
                  type="button"
                  className={`nav-pill ${activeView === 'chat' ? 'active' : ''}`}
                  onClick={() => setActiveView('chat')}
                >
                  AI Assistant
                </button>
              </nav>
              <span className="user-label">{user.name}</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? 'Logging out...' : 'Log out'}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="main-container main-wide">
        {sessionError && (
          <div className="banner-error" role="alert">
            {sessionError}
          </div>
        )}

        {checkingSession ? (
          <div className="center-narrow">
            <div className="loading-box">Checking your session...</div>
          </div>
        ) : user ? (
          <>
            <div hidden={activeView !== 'workspace'}>
              <Workspace
                onActiveProjectChange={setActiveProject}
                refreshKey={taskRefreshKey}
              />
            </div>
            <div hidden={activeView !== 'chat'}>
              <ChatPanel
                activeProject={activeProject}
                onTasksMutated={handleTasksMutated}
              />
            </div>
          </>
        ) : (
          <AuthForm onAuthenticated={handleAuthenticated} />
        )}
      </main>
    </div>
  );
}

export default App;
