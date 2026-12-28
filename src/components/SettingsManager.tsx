import React, { useState, useEffect } from 'react';
import { 
  Settings, FileSpreadsheet, Users, ShieldCheck, ShieldAlert, Check, RefreshCw, 
  HelpCircle, Trash2, Key, Info, ExternalLink, Link2, Copy, AlertTriangle, Play,
  Calendar, FolderOpen, Mail, Video, CheckSquare, MessageSquare, FileText, GraduationCap, Presentation, Image, AlertCircle, Sparkles
} from 'lucide-react';
import { getAccessToken, setAccessToken, signInWithGoogle, linkGoogleAccount, auth } from '../firebase';
import { UserSettings } from '../types';
import InfoTooltip from './InfoTooltip';
import GooglePicker from './GooglePicker';
import BrokerManager from './BrokerManager';
import WhatsAppNotificationPrefsCard from './WhatsAppNotificationPrefsCard';
import toast from 'react-hot-toast';
import { testGeminiApiKey, GEMINI_MODEL, getApiKey } from '../services/clientGemini';
interface SettingsManagerProps {
  user: any;
  userSettings: UserSettings | null;
  onUpdateUserSettings: (settings: Partial<UserSettings>) => Promise<void>;
  onNavigateToTab: (tab: string) => void;
  notificationPermission?: NotificationPermission;
  onRequestNotificationPermission?: () => Promise<boolean>;
  pushTokenSynced?: boolean;
  pushTokenError?: string | null;
  onSyncPushDevice?: () => Promise<boolean>;
}

type ServiceType = 'sheets' | 'contacts' | 'calendar' | 'drive' | 'gmail' | 'meet' | 'tasks' | 'chat' | 'forms' | 'classroom' | 'docs' | 'slides' | 'photos';

interface ServiceConfig {
  id: ServiceType;
  name: string;
  category: string;
  description: string;
  icon: React.ComponentType<any>;
  themeColor: 'emerald' | 'indigo' | 'rose' | 'blue' | 'red' | 'teal' | 'sky' | 'cyan' | 'violet' | 'amber' | 'yellow';
  tabName: string;
}

export default function SettingsManager({
  user,
  userSettings,
  onUpdateUserSettings,
  onNavigateToTab,
  notificationPermission,
  onRequestNotificationPermission,
  pushTokenSynced,
  pushTokenError,
  onSyncPushDevice
}: SettingsManagerProps) {
  // Access token state
  const [token, setToken] = useState<string | null>(getAccessToken());
  
  // Link status states from localStorage 
  const getIntegrationState = (service: ServiceType): boolean => {
    if (userSettings?.integrations && userSettings.integrations[service] !== undefined) {
      return userSettings.integrations[service] && !!getAccessToken();
    }
    const stored = localStorage.getItem(`google_${service}_linked`);
    if (stored === null) return !!getAccessToken();
    return stored === 'true' && !!getAccessToken();
  };

  const [isSheetsLinked, setIsSheetsLinked] = useState(() => getIntegrationState('sheets'));
  const [isContactsLinked, setIsContactsLinked] = useState(() => getIntegrationState('contacts'));
  const [isCalendarLinked, setIsCalendarLinked] = useState(() => getIntegrationState('calendar'));
  const [isDriveLinked, setIsDriveLinked] = useState(() => getIntegrationState('drive'));
  const [isGmailLinked, setIsGmailLinked] = useState(() => getIntegrationState('gmail'));
  const [isMeetLinked, setIsMeetLinked] = useState(() => getIntegrationState('meet'));
  const [isTasksLinked, setIsTasksLinked] = useState(() => getIntegrationState('tasks'));
  const [isChatLinked, setIsChatLinked] = useState(() => getIntegrationState('chat'));
  const [isFormsLinked, setIsFormsLinked] = useState(() => getIntegrationState('forms'));
  const [isClassroomLinked, setIsClassroomLinked] = useState(() => getIntegrationState('classroom'));
  const [isDocsLinked, setIsDocsLinked] = useState(() => getIntegrationState('docs'));
  const [isSlidesLinked, setIsSlidesLinked] = useState(() => getIntegrationState('slides'));
  const [isPhotosLinked, setIsPhotosLinked] = useState(() => getIntegrationState('photos'));

  useEffect(() => {
    setIsSheetsLinked(getIntegrationState('sheets'));
    setIsContactsLinked(getIntegrationState('contacts'));
    setIsCalendarLinked(getIntegrationState('calendar'));
    setIsDriveLinked(getIntegrationState('drive'));
    setIsGmailLinked(getIntegrationState('gmail'));
    setIsMeetLinked(getIntegrationState('meet'));
    setIsTasksLinked(getIntegrationState('tasks'));
    setIsChatLinked(getIntegrationState('chat'));
    setIsFormsLinked(getIntegrationState('forms'));
    setIsClassroomLinked(getIntegrationState('classroom'));
    setIsDocsLinked(getIntegrationState('docs'));
    setIsSlidesLinked(getIntegrationState('slides'));
    setIsPhotosLinked(getIntegrationState('photos'));
  }, [userSettings?.integrations]);

  // Gemini AI Key configuration
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => localStorage.getItem('custom_gemini_api_key') || getApiKey());
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestStatus, setGeminiTestStatus] = useState<{ success?: boolean; message?: string } | null>(null);

  const handleSaveGeminiKey = () => {
    const trimmed = geminiKeyInput.trim();
    if (trimmed) {
      localStorage.setItem('custom_gemini_api_key', trimmed);
      toast.success('Gemini API Key saved successfully!');
    } else {
      localStorage.removeItem('custom_gemini_api_key');
      toast.success('Custom Gemini API Key cleared.');
    }
    setGeminiTestStatus(null);
  };

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setGeminiTestStatus(null);
    try {
      const res = await testGeminiApiKey(geminiKeyInput.trim());
      setGeminiTestStatus(res);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setTestingGemini(false);
    }
  };

  // Removed custom config states since Firebase handles OAuth automatically
  const [manualAccessToken, setManualAccessToken] = useState('');
  
  // Spreadsheet settings configuration
  const [spreadsheetId, setSpreadsheetId] = useState(userSettings?.googleSpreadsheetId || '');
  const [savingSpreadsheetId, setSavingSpreadsheetId] = useState(false);
  
  // Status and logs state for transparency
  const [logs, setLogs] = useState<string[]>([]);

  const addLog = (message: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs(prev => [`[${time}] ${message}`, ...prev].slice(0, 30));
  };

  useEffect(() => {
    const handleTokenChange = () => {
      const activeToken = getAccessToken();
      setToken(activeToken);
      if (!activeToken) {
        setIsSheetsLinked(false);
        setIsContactsLinked(false);
        setIsCalendarLinked(false);
        setIsDriveLinked(false);
        setIsGmailLinked(false);
        setIsMeetLinked(false);
        setIsTasksLinked(false);
        setIsChatLinked(false);
        setIsFormsLinked(false);
        setIsClassroomLinked(false);
        setIsDocsLinked(false);
        setIsSlidesLinked(false);
        setIsPhotosLinked(false);
        
        const services: ServiceType[] = ['sheets', 'contacts', 'calendar', 'drive', 'gmail', 'meet', 'tasks', 'chat', 'forms', 'classroom', 'docs', 'slides', 'photos'];
        const integrations: Record<string, boolean> = {};
        services.forEach(srv => {
          localStorage.setItem(`google_${srv}_linked`, 'false');
          integrations[srv] = false;
        });
        if (onUpdateUserSettings) {
          onUpdateUserSettings({ integrations });
        }
      } else {
        setIsSheetsLinked(getIntegrationState('sheets'));
        setIsContactsLinked(getIntegrationState('contacts'));
        setIsCalendarLinked(getIntegrationState('calendar'));
        setIsDriveLinked(getIntegrationState('drive'));
        setIsGmailLinked(getIntegrationState('gmail'));
        setIsMeetLinked(getIntegrationState('meet'));
        setIsTasksLinked(getIntegrationState('tasks'));
        setIsChatLinked(getIntegrationState('chat'));
        setIsFormsLinked(getIntegrationState('forms'));
        setIsClassroomLinked(getIntegrationState('classroom'));
        setIsDocsLinked(getIntegrationState('docs'));
        setIsSlidesLinked(getIntegrationState('slides'));
        setIsPhotosLinked(getIntegrationState('photos'));
      }
    };
    window.addEventListener('google-token-changed', handleTokenChange);
    return () => window.removeEventListener('google-token-changed', handleTokenChange);
  }, []);

  useEffect(() => {
    if (userSettings?.googleSpreadsheetId) {
      setSpreadsheetId(userSettings.googleSpreadsheetId);
    }
  }, [userSettings]);
  const getServiceLabel = (service: ServiceType): string => {
    switch (service) {
      case 'sheets': return 'Google Sheets';
      case 'contacts': return 'Google Contacts';
      case 'calendar': return 'Google Calendar';
      case 'drive': return 'Google Drive';
      case 'gmail': return 'Gmail';
      case 'meet': return 'Google Meet';
      case 'tasks': return 'Google Tasks';
      case 'chat': return 'Google Chat';
      case 'forms': return 'Google Forms';
      case 'docs': return 'Google Docs';
      case 'slides': return 'Google Slides';
      case 'photos': return 'Google Photos';
      case 'classroom': return 'Google Classroom';
    }
  };

  const isLinked = (id: ServiceType): boolean => {
    switch (id) {
      case 'sheets': return isSheetsLinked;
      case 'contacts': return isContactsLinked;
      case 'calendar': return isCalendarLinked;
      case 'drive': return isDriveLinked;
      case 'gmail': return isGmailLinked;
      case 'meet': return isMeetLinked;
      case 'tasks': return isTasksLinked;
      case 'chat': return isChatLinked;
      case 'forms': return isFormsLinked;
      case 'docs': return isDocsLinked;
      case 'slides': return isSlidesLinked;
      case 'photos': return isPhotosLinked;
      case 'classroom': return isClassroomLinked;
    }
  };

  const setServiceLinkedState = (service: ServiceType, state: boolean) => {
    switch (service) {
      case 'sheets': setIsSheetsLinked(state); break;
      case 'contacts': setIsContactsLinked(state); break;
      case 'calendar': setIsCalendarLinked(state); break;
      case 'drive': setIsDriveLinked(state); break;
      case 'gmail': setIsGmailLinked(state); break;
      case 'meet': setIsMeetLinked(state); break;
      case 'tasks': setIsTasksLinked(state); break;
      case 'chat': setIsChatLinked(state); break;
      case 'forms': setIsFormsLinked(state); break;
      case 'docs': setIsDocsLinked(state); break;
      case 'slides': setIsSlidesLinked(state); break;
      case 'photos': setIsPhotosLinked(state); break;
      case 'classroom': setIsClassroomLinked(state); break;
    }
  };

  // Standard Google Sign in Redirect Auth flow
  const handleOAuthLogin = async (targetService: ServiceType) => {
    const serviceName = getServiceLabel(targetService);
    addLog(`🔗 Connecting ${serviceName} using standard Firebase Auth...`);
    try {
      const userProviders = auth.currentUser?.providerData?.map(p => p.providerId) || [];
      if (!userProviders.includes('google.com')) {
        addLog(`🔗 Linking Google Account to existing profile...`);
        await linkGoogleAccount();
      } else {
        await signInWithGoogle();
      }
      
      setServiceLinkedState(targetService, true);
      localStorage.setItem(`google_${targetService}_linked`, 'true');
      if (onUpdateUserSettings) {
        onUpdateUserSettings({ 
          integrations: { ...(userSettings?.integrations || {}), [targetService]: true } 
        });
      }
      
      window.dispatchEvent(new Event('google-token-changed'));
      addLog(`✅ Google Auth connection linked successfully.`);
      toast.success(`🎉 Successfully connected and configured ${serviceName}!`);
    } catch (err: any) {
       addLog(`❌ Auth error: ${err.message}`);
       toast.error(`Sign-In Error: ${err.message}`);
    }
  };

  // Manual pasting of OAuth Access Token
  const handleApplyManualToken = (targetService: ServiceType) => {
    const cleanToken = manualAccessToken.trim();
    if (!cleanToken) {
      toast.error("Please paste a valid Google Access Token.");
      return;
    }
    setAccessToken(cleanToken);
    setToken(cleanToken);
    
    setServiceLinkedState(targetService, true);
    localStorage.setItem(`google_${targetService}_linked`, 'true');
    if (onUpdateUserSettings) {
      onUpdateUserSettings({ 
        integrations: { ...(userSettings?.integrations || {}), [targetService]: true } 
      });
    }
    
    window.dispatchEvent(new Event('google-token-changed'));
    const serviceName = getServiceLabel(targetService);
    addLog(`✅ Manual access token loaded for ${serviceName}.`);
    toast.success(`🎉 Success! Access Token activated for ${serviceName}.`);
    setManualAccessToken('');
  };

  // Save the custom Spreadsheet ID
  const handleSaveSpreadsheetId = async () => {
    if (!user) return;
    setSavingSpreadsheetId(true);
    addLog(`💾 Committing target Spreadsheet ID: ${spreadsheetId}`);
    try {
      await onUpdateUserSettings({
        googleSpreadsheetId: spreadsheetId.trim()
      });
      addLog(`✅ Target spreadsheet updated inside remote metadata.`);
      toast.success('📅 Google Spreadsheet ID updated successfully!');
    } catch (err: any) {
      addLog(`❌ Spreadsheet save failed: ${err.message}`);
      toast.error(`Error saving Spreadsheet ID: ${err.message}`);
    } finally {
      setSavingSpreadsheetId(false);
    }
  };

  // Unlinking / Disconnecting individual services
  const handleUnlink = (targetService: ServiceType) => {
    const serviceLabel = getServiceLabel(targetService);
    if (confirm(`Are you sure you want to unlink and disconnect ${serviceLabel}?`)) {
      addLog(`🔌 Disconnecting ${serviceLabel} sync...`);
      
      setServiceLinkedState(targetService, false);
      localStorage.setItem(`google_${targetService}_linked`, 'false');
      if (onUpdateUserSettings) {
        onUpdateUserSettings({ 
          integrations: { ...(userSettings?.integrations || {}), [targetService]: false } 
        });
      }

      const services: ServiceType[] = ['sheets', 'contacts', 'calendar', 'drive', 'gmail', 'meet', 'tasks', 'chat', 'forms', 'classroom', 'docs', 'slides', 'photos'];
      const remainsAny = services.some(srv => localStorage.getItem(`google_${srv}_linked`) === 'true');
      
      if (!remainsAny) {
        setAccessToken(null);
        setToken(null);
        addLog(`🧹 All service modules unlinked. Central Google access token removed.`);
      }

      window.dispatchEvent(new Event('google-token-changed'));
      toast.success(`✅ ${serviceLabel} disconnected successfully!`);
    }
  };

  // 10 Services Array Mappings
  const serviceConfigs: ServiceConfig[] = [
    {
      id: 'sheets',
      name: 'Google Sheets sync',
      category: 'Spreadsheet cloud export',
      description: '',
      icon: FileSpreadsheet,
      themeColor: 'emerald',
      tabName: 'sheets'
    },
    {
      id: 'contacts',
      name: 'Google Contacts sync',
      category: 'Rolodex phone directory',
      description: '',
      icon: Users,
      themeColor: 'indigo',
      tabName: 'contacts'
    },
    {
      id: 'calendar',
      name: 'Google Calendar sync',
      category: 'Scheduling & timeline',
      description: '',
      icon: Calendar,
      themeColor: 'rose',
      tabName: 'tasks'
    },
    {
      id: 'drive',
      name: 'Google Drive library',
      category: 'Cloud file storage',
      description: '',
      icon: FolderOpen,
      themeColor: 'blue',
      tabName: 'workspace'
    },
    {
      id: 'gmail',
      name: 'Gmail mailbox',
      category: 'Secure client emails',
      description: '',
      icon: Mail,
      themeColor: 'red',
      tabName: 'workspace'
    },
    {
      id: 'meet',
      name: 'Google Meet',
      category: 'Video meetings engine',
      description: '',
      icon: Video,
      themeColor: 'teal',
      tabName: 'workspace'
    },
    {
      id: 'tasks',
      name: 'Google Tasks sync',
      category: 'Personal todo boards',
      description: '',
      icon: CheckSquare,
      themeColor: 'sky',
      tabName: 'workspace'
    },
    {
      id: 'chat',
      name: 'Google Chat spaces',
      category: 'Workspace communications',
      description: '',
      icon: MessageSquare,
      themeColor: 'cyan',
      tabName: 'workspace'
    },
    {
      id: 'forms',
      name: 'Google Forms',
      category: 'Customer survey data',
      description: '',
      icon: FileText,
      themeColor: 'violet',
      tabName: 'workspace'
    },
    {
      id: 'classroom',
      name: 'Google Classroom',
      category: 'Education courses',
      description: '',
      icon: GraduationCap,
      themeColor: 'amber',
      tabName: 'workspace'
    },
    {
      id: 'docs',
      name: 'Google Docs API',
      category: 'Cloud document engine',
      description: '',
      icon: FileText,
      themeColor: 'blue',
      tabName: 'workspace'
    },
    {
      id: 'slides',
      name: 'Google Slides API',
      category: 'Presentations',
      description: '',
      icon: Presentation,
      themeColor: 'yellow',
      tabName: 'workspace'
    },
    {
      id: 'photos',
      name: 'Google Photos API',
      category: 'Media & albums',
      description: '',
      icon: Image,
      themeColor: 'cyan',
      tabName: 'workspace'
    }
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 w-full space-y-5" id="settings-manager-panel">
      
      {/* Settings Header */}
      <div className="flex justify-between items-center pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-slate-900 text-white rounded-lg">
            <Settings size={20} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">App settings & integrations</h2>
            <p className="text-xs text-slate-900 mt-0.5">Connected services and Google authorization</p>
          </div>
        </div>
        <div className="text-right hidden md:block bg-slate-50 border border-slate-200/60 px-3 py-1.5 rounded-xl">
          <div className="text-xs font-semibold text-slate-950 flex items-center gap-1.5 justify-end">
            <Users size={12} className="text-slate-900" />
            {user?.displayName || 'Authorized User'}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-900 mt-0.5">{user?.email || 'No email linked'}</div>
        </div>
      </div>

      {/* GOOGLE GEMINI AI CONFIGURATION */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-slate-900 text-white rounded-lg flex items-center justify-center shrink-0">
              <Key size={15} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Google Gemini AI Engine</h3>
                <span className="bg-slate-100 text-slate-900 text-[11px] font-mono font-medium px-2 py-0.5 rounded-md border border-slate-200/80">
                  {GEMINI_MODEL}
                </span>
              </div>
              <p className="text-xs text-slate-900 mt-0.5">
                Powers financial assistant, SMS parsing, receipt OCR, and bank statement import
              </p>
            </div>
          </div>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-900 hover:text-slate-900 transition-colors self-start sm:self-auto py-1 px-2 rounded-lg hover:bg-slate-100"
          >
            <span>Get API key</span>
            <ExternalLink size={12} />
          </a>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-900 mb-1.5">
              API Key
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-900">
                  <Key size={13} />
                </div>
                <input
                  type="password"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder="Paste your Gemini API key (AQ... or AIza...)"
                  className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400 transition-colors placeholder:font-sans placeholder:text-slate-800"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSaveGeminiKey}
                  className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  Save key
                </button>
                <button
                  type="button"
                  onClick={handleTestGemini}
                  disabled={testingGemini}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-900 text-xs font-medium rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={12} className={testingGemini ? 'animate-spin' : ''} />
                  <span>{testingGemini ? 'Testing' : 'Test key'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Test Status Banner */}
          {geminiTestStatus && (
            <div className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
              geminiTestStatus.success
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                : 'bg-rose-50/60 border-rose-200 text-rose-900'
            }`}>
              {geminiTestStatus.success ? (
                <Check size={14} className="text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={14} className="text-rose-700 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <p className="font-semibold">{geminiTestStatus.success ? 'Connected' : 'Connection failed'}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">{geminiTestStatus.message}</p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-slate-900">
            <Info size={12} className="shrink-0 text-slate-900" />
            <span>Stored locally in browser only.</span>
          </div>
        </div>
      </div>

      {/* GOOGLE INTEGRATIONS LIST */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Google Workspace integrations</h3>
            <span className="bg-slate-100 text-slate-900 text-xs font-medium px-2 py-0.5 rounded-full font-mono tabular-nums">
              {serviceConfigs.length} modules
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {serviceConfigs.map((config) => (
            <div key={config.id} className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col justify-between hover:border-slate-300 transition-colors">
              <div>
                <div className="flex justify-between items-start mb-2">
                  <div className="p-1.5 rounded-md bg-slate-100 text-slate-900">
                    <config.icon size={16} />
                  </div>
                  {isLinked(config.id) ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/50 px-2 py-0.5 rounded-xl">
                      <Check size={12} /> Connected
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-slate-900 bg-slate-100 px-2 py-0.5 rounded-xl">
                      Disconnected
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-semibold text-slate-900">{config.name}</h4>
                <p className="text-xs text-slate-900 mt-0.5 mb-2">{config.category}</p>
                {config.description && <p className="text-xs text-slate-900 leading-relaxed mb-3">{config.description}</p>}
              </div>
              
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between mt-auto">
                {isLinked(config.id) ? (
                  <>
                    <button
                      onClick={() => onNavigateToTab(config.tabName)}
                      className="text-xs font-medium text-slate-900 hover:text-slate-700 flex items-center gap-1"
                    >
                      <ExternalLink size={12} /> Open tool
                    </button>
                    <button
                      onClick={() => handleUnlink(config.id)}
                      className="text-xs font-medium text-rose-600 hover:text-rose-700 flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => handleOAuthLogin(config.id)}
                    className="w-full bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white text-xs font-medium py-2.5 rounded-xl transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <AlertCircle size={14} /> Connect via Google
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* WHATSAPP & PUSH NOTIFICATION PREFERENCES */}
      <div className="mt-4">
        <WhatsAppNotificationPrefsCard
          prefs={userSettings?.whatsappNotifications}
          onSave={async (next) => {
            await onUpdateUserSettings({ whatsappNotifications: next });
          }}
          permission={notificationPermission}
          onRequestPermission={onRequestNotificationPermission}
          pushTokenSynced={pushTokenSynced}
          pushTokenError={pushTokenError}
          onSyncPushDevice={onSyncPushDevice}
          showTestButton
          compact
        />
      </div>

      {/* BROKER MANAGER INTEGRATION */}
      <div className="mt-4 border-t border-slate-200 pt-4">

      </div>

    </div>
  );
}
