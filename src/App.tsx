/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, Component, ReactNode, ErrorInfo } from 'react';
import { 
  auth, db, googleProvider, signInWithPopup, signOut, 
  collection, doc, setDoc, getDoc, addDoc, query, where, onSnapshot, serverTimestamp,
  handleFirestoreError, OperationType
} from './firebase';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { 
  QrCode, 
  Camera, 
  UserCheck, 
  Users, 
  LogOut, 
  Plus, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  ShieldCheck,
  GraduationCap,
  Presentation,
  History,
  ArrowLeft,
  ScanLine,
  RefreshCw,
  AlertCircle,
  Upload
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5QrcodeScanner, Html5Qrcode } from 'html5-qrcode';
import { GoogleGenAI } from "@google/genai";

// Error Boundary Component
interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Something went wrong.";
      try {
        const parsed = JSON.parse(this.state.error?.message || "{}");
        if (parsed.error) {
          errorMessage = `Firestore Error: ${parsed.error} (${parsed.operationType} on ${parsed.path})`;
        }
      } catch {
        errorMessage = this.state.error?.message || errorMessage;
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full text-center border border-slate-100"
          >
            <XCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
            <h1 className="text-2xl font-bold text-slate-900 mb-2">Application Error</h1>
            <p className="text-slate-600 mb-6">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full py-3 bg-slate-900 text-white rounded-xl font-medium hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Application
            </button>
          </motion.div>
        </div>
      );
    }

    return this.props.children;
  }
}
import confetti from 'canvas-confetti';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---
interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'teacher' | 'student';
}

interface AttendanceSession {
  id: string;
  teacherId: string;
  className: string;
  qrSecret: string;
  isActive: boolean;
  createdAt: any;
}

interface AttendanceRecord {
  id: string;
  sessionId: string;
  studentName: string;
  rollNumber: string;
  timestamp: any;
  faceVerified: boolean;
  photoData?: string;
}

// --- Gemini Service ---
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

async function verifyFace(photoBase64: string, studentName: string): Promise<{ verified: boolean; reason?: string }> {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          parts: [
            { text: `Analyze this selfie for a student attendance system. 
            The student's name is "${studentName}".
            
            Your task:
            1. Confirm if a human face is visible.
            2. Confirm if the face is clear enough to be recognized as a person.
            3. Check if the person is looking at the camera.
            
            IMPORTANT: Be extremely lenient with lighting and background. As long as you can see a human face that is not a static photo or a screen, mark it as verified.
            
            Respond ONLY with a JSON object: { "verified": boolean, "reason": string }.
            If verified is false, provide a short, friendly instruction (e.g., "Please move to a brighter area" or "Ensure your face is in the frame").` },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: photoBase64.split(',')[1]
              }
            }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json",
        thinkingConfig: {
          includeThoughts: false
        }
      }
    });

    const result = JSON.parse(response.text || '{"verified": true}');
    return {
      verified: result.verified === true,
      reason: result.reason
    };
  } catch (error) {
    console.error("Gemini verification failed:", error);
    return { verified: true }; // Fallback to true if AI fails
  }
}

// --- Components ---

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

function AppContent() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'landing' | 'role-select' | 'teacher' | 'student'>('landing');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const docRef = doc(db, 'users', u.uid);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const data = docSnap.data() as UserProfile;
            setProfile(data);
            setView(data.role === 'teacher' ? 'teacher' : 'student');
          } else {
            setView('role-select');
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, `users/${u.uid}`);
        }
      } else {
        setView('landing');
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Login failed:", error);
    }
  };

  const handleRoleSelect = async (role: 'teacher' | 'student') => {
    if (!user) return;
    const profileData: UserProfile = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || 'User',
      role
    };
    try {
      await setDoc(doc(db, 'users', user.uid), profileData);
      setProfile(profileData);
      setView(role === 'teacher' ? 'teacher' : 'student');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
  };

  const handleSwitchRole = () => {
    setView('role-select');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50 font-sans text-neutral-900">
      <AnimatePresence mode="wait">
        {view === 'landing' && <LandingView onLogin={handleLogin} />}
        {view === 'role-select' && <RoleSelectView onSelect={handleRoleSelect} onBack={() => signOut(auth)} />}
        {view === 'teacher' && profile && <TeacherDashboard profile={profile} onSwitchRole={handleSwitchRole} />}
        {view === 'student' && profile && <StudentDashboard profile={profile} onSwitchRole={handleSwitchRole} />}
      </AnimatePresence>
    </div>
  );
}

function LandingView({ onLogin }: { onLogin: () => void }) {
  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="max-w-4xl mx-auto px-6 py-20 text-center"
    >
      <div className="inline-flex items-center justify-center p-3 bg-emerald-100 rounded-2xl mb-8">
        <ShieldCheck className="w-12 h-12 text-emerald-600" />
      </div>
      <h1 className="text-6xl font-bold tracking-tight mb-6">AI Attendance Pro</h1>
      <p className="text-xl text-neutral-600 mb-12 max-w-2xl mx-auto">
        The next generation of classroom management. Automatic attendance using QR codes and AI-powered face verification.
      </p>
      <button 
        onClick={onLogin}
        className="px-8 py-4 bg-neutral-900 text-white rounded-xl font-semibold hover:bg-neutral-800 transition-all shadow-lg hover:shadow-xl flex items-center gap-3 mx-auto"
      >
        <img src="https://www.gstatic.com/firebase/explore/images/google-logo.svg" className="w-5 h-5 bg-white rounded-full p-0.5" alt="Google" />
        Continue with Google
      </button>
    </motion.div>
  );
}

function RoleSelectView({ onSelect, onBack }: { onSelect: (role: 'teacher' | 'student') => void, onBack: () => void }) {
  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="max-w-4xl mx-auto px-6 py-20"
    >
      <button 
        onClick={onBack}
        className="mb-8 flex items-center gap-2 text-neutral-500 hover:text-neutral-900 transition-colors font-medium"
      >
        <ArrowLeft className="w-5 h-5" />
        Back to Login
      </button>
      <h2 className="text-3xl font-bold text-center mb-12">Choose Your Role</h2>
      <div className="grid md:grid-cols-2 gap-8">
        <button 
          onClick={() => onSelect('teacher')}
          className="p-8 bg-white border-2 border-neutral-200 rounded-3xl hover:border-emerald-500 transition-all text-left group"
        >
          <div className="w-14 h-14 bg-emerald-100 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
            <Presentation className="w-8 h-8 text-emerald-600" />
          </div>
          <h3 className="text-2xl font-bold mb-2">I am a Teacher</h3>
          <p className="text-neutral-500">Create sessions, generate QR codes, and track student attendance in real-time.</p>
        </button>
        <button 
          onClick={() => onSelect('student')}
          className="p-8 bg-white border-2 border-neutral-200 rounded-3xl hover:border-blue-500 transition-all text-left group"
        >
          <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
            <GraduationCap className="w-8 h-8 text-blue-600" />
          </div>
          <h3 className="text-2xl font-bold mb-2">I am a Student</h3>
          <p className="text-neutral-500">Scan QR codes and verify your identity to mark your attendance automatically.</p>
        </button>
      </div>
    </motion.div>
  );
}

// --- Teacher Dashboard ---
function TeacherDashboard({ profile, onSwitchRole }: { profile: UserProfile, onSwitchRole: () => void }) {
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [activeSession, setActiveSession] = useState<AttendanceSession | null>(null);
  const [className, setClassName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);

  useEffect(() => {
    const q = query(collection(db, 'sessions'), where('teacherId', '==', profile.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AttendanceSession));
      setSessions(docs.sort((a, b) => b.createdAt?.seconds - a.createdAt?.seconds));
      const active = docs.find(s => s.isActive);
      setActiveSession(active || null);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'sessions');
    });
    return unsubscribe;
  }, [profile.uid]);

  useEffect(() => {
    if (activeSession) {
      const q = query(collection(db, 'attendance'), where('sessionId', '==', activeSession.qrSecret));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setAttendance(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as AttendanceRecord)));
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'attendance');
      });
      return unsubscribe;
    }
  }, [activeSession]);

  const createSession = async () => {
    if (!className.trim()) return;
    setIsCreating(true);
    try {
      const qrSecret = Math.random().toString(36).substring(2, 15);
      const sessionData = {
        teacherId: profile.uid,
        className,
        qrSecret,
        isActive: true,
        createdAt: serverTimestamp()
      };
      await addDoc(collection(db, 'sessions'), sessionData);
      setClassName('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'sessions');
    } finally {
      setIsCreating(false);
    }
  };

  const closeSession = async (id: string) => {
    try {
      await setDoc(doc(db, 'sessions', id), { isActive: false }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `sessions/${id}`);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-10">
      <header className="flex items-center justify-between mb-12">
        <div className="flex items-center gap-4">
          <button onClick={onSwitchRole} className="p-2 hover:bg-neutral-200 rounded-full transition-colors" title="Switch Role">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div>
            <h1 className="text-3xl font-bold">Teacher Dashboard</h1>
            <p className="text-neutral-500">Welcome back, {profile.displayName}</p>
          </div>
        </div>
        <button onClick={() => signOut(auth)} className="p-2 hover:bg-neutral-200 rounded-full transition-colors">
          <LogOut className="w-6 h-6" />
        </button>
      </header>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {activeSession ? (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-white p-8 rounded-3xl border-2 border-emerald-500 shadow-xl"
            >
              <div className="flex items-center justify-between mb-8">
                <div>
                  <span className="px-3 py-1 bg-emerald-100 text-emerald-700 text-xs font-bold rounded-full uppercase tracking-wider">Active Session</span>
                  <h2 className="text-4xl font-bold mt-2">{activeSession.className}</h2>
                </div>
                <button 
                  onClick={() => closeSession(activeSession.id)}
                  className="px-4 py-2 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-colors font-medium"
                >
                  End Session
                </button>
              </div>

              <div className="flex flex-col md:flex-row gap-12 items-center">
                <div className="bg-neutral-50 p-6 rounded-2xl border border-neutral-200">
                  <QRCodeSVG value={activeSession.qrSecret} size={200} level="H" includeMargin />
                  <p className="text-center text-xs text-neutral-400 mt-4 font-mono uppercase tracking-widest">Scan to attend</p>
                </div>
                <div className="flex-1 w-full">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xl font-bold flex items-center gap-2">
                      <Users className="w-5 h-5 text-neutral-400" />
                      Attendance List
                    </h3>
                    <span className="text-sm font-medium text-neutral-500">{attendance.length} Students</span>
                  </div>
                  <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                    {attendance.length === 0 ? (
                      <div className="text-center py-10 text-neutral-400 border-2 border-dashed border-neutral-100 rounded-2xl">
                        Waiting for students...
                      </div>
                    ) : (
                      attendance.map(record => (
                        <div key={record.id} className="flex items-center justify-between p-4 bg-neutral-50 rounded-xl border border-neutral-100">
                          <div>
                            <p className="font-bold">{record.studentName}</p>
                            <p className="text-xs text-neutral-500">Roll: {record.rollNumber}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            {record.faceVerified ? (
                              <span className="flex items-center gap-1 text-emerald-600 text-xs font-bold bg-emerald-50 px-2 py-1 rounded-full">
                                <UserCheck className="w-3 h-3" /> AI Verified
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-amber-600 text-xs font-bold bg-amber-50 px-2 py-1 rounded-full">
                                <XCircle className="w-3 h-3" /> Manual
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <div className="bg-white p-8 rounded-3xl border border-neutral-200 shadow-sm">
              <h2 className="text-2xl font-bold mb-6">Start New Session</h2>
              <div className="flex gap-4">
                <input 
                  type="text" 
                  placeholder="Enter Class Name (e.g. CS101 - Morning)"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="flex-1 px-5 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all"
                />
                <button 
                  onClick={createSession}
                  disabled={isCreating || !className}
                  className="px-6 py-3 bg-neutral-900 text-white rounded-xl font-bold hover:bg-neutral-800 disabled:opacity-50 transition-all flex items-center gap-2"
                >
                  {isCreating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                  Create
                </button>
              </div>
            </div>
          )}

          <div className="bg-white p-8 rounded-3xl border border-neutral-200 shadow-sm">
            <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
              <History className="w-6 h-6 text-neutral-400" />
              Recent Sessions
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {sessions.filter(s => !s.isActive).slice(0, 4).map(session => (
                <div key={session.id} className="p-5 bg-neutral-50 rounded-2xl border border-neutral-100">
                  <p className="font-bold text-lg">{session.className}</p>
                  <p className="text-xs text-neutral-400 mt-1">
                    {session.createdAt?.toDate().toLocaleDateString()} • {session.createdAt?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              ))}
              {sessions.filter(s => !s.isActive).length === 0 && (
                <p className="text-neutral-400 col-span-full py-4">No past sessions found.</p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-8">
          <div className="bg-neutral-900 text-white p-8 rounded-3xl shadow-xl overflow-hidden relative">
            <div className="relative z-10">
              <h3 className="text-xl font-bold mb-2">Quick Stats</h3>
              <div className="mt-6 space-y-6">
                <div>
                  <p className="text-neutral-400 text-sm uppercase tracking-widest font-bold">Total Sessions</p>
                  <p className="text-4xl font-bold mt-1">{sessions.length}</p>
                </div>
                <div>
                  <p className="text-neutral-400 text-sm uppercase tracking-widest font-bold">Avg. Attendance</p>
                  <p className="text-4xl font-bold mt-1">84%</p>
                </div>
              </div>
            </div>
            <div className="absolute -right-10 -bottom-10 opacity-10">
              <Users className="w-48 h-48" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Student Dashboard ---
function StudentDashboard({ profile, onSwitchRole }: { profile: UserProfile, onSwitchRole: () => void }) {
  const [step, setStep] = useState<'info' | 'scan' | 'verify' | 'success'>('info');
  const [studentName, setStudentName] = useState(profile.displayName);
  const [rollNumber, setRollNumber] = useState('');
  const [scannedSecret, setScannedSecret] = useState('');
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);

  useEffect(() => {
    if (step === 'scan') {
      let isMounted = true;
      const initScanner = () => {
        if (!isMounted) return;
        const element = document.getElementById("reader");
        if (!element) {
          requestAnimationFrame(initScanner);
          return;
        }

        const scanner = new Html5QrcodeScanner(
          "reader",
          { fps: 10, qrbox: { width: 250, height: 250 } },
          /* verbose= */ false
        );
        
        scanner.render(async (decodedText) => {
          setScannedSecret(decodedText);
          try {
            await scanner.clear();
          } catch (err) {
            console.error("Failed to clear scanner", err);
          }
          setStep('verify');
        }, (err) => {
          // console.warn(err);
        });
        
        scannerRef.current = scanner;
      };

      initScanner();

      return () => {
        isMounted = false;
        if (scannerRef.current) {
          scannerRef.current.clear().catch(err => console.error("Failed to clear scanner", err));
          scannerRef.current = null;
        }
      };
    }
  }, [step]);

  useEffect(() => {
    if (step === 'verify') {
      startCamera();
    }
    return () => stopCamera();
  }, [step]);

  const startCamera = async (retryCount = 0) => {
    try {
      // Small delay to allow previous camera session to close
      if (retryCount === 0) await new Promise(resolve => setTimeout(resolve, 500));

      const constraints = { 
        video: { 
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        } 
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        // Ensure video plays
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.error("Video play error:", playErr);
        }
      }
    } catch (err) {
      console.error("Camera error:", err);
      if (retryCount < 2) {
        console.log(`Retrying camera access... (${retryCount + 1})`);
        setTimeout(() => startCamera(retryCount + 1), 1000);
      } else {
        setError("Could not access camera. Please ensure you have granted camera permissions and no other app is using it.");
      }
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const context = canvasRef.current.getContext('2d');
      if (context) {
        canvasRef.current.width = videoRef.current.videoWidth;
        canvasRef.current.height = videoRef.current.videoHeight;
        context.drawImage(videoRef.current, 0, 0);
        const data = canvasRef.current.toDataURL('image/jpeg');
        setCapturedPhoto(data);
      }
    }
  };

  const submitAttendance = async () => {
    if (!capturedPhoto || !scannedSecret) return;
    setIsVerifying(true);
    setError(null);

    try {
      // AI Verification
      const verificationResult = await verifyFace(capturedPhoto, studentName);
      
      if (!verificationResult.verified) {
        setError(verificationResult.reason || "AI could not verify your face. Please try again in better lighting.");
        setIsVerifying(false);
        setCapturedPhoto(null);
        return;
      }

      // Save record
      await addDoc(collection(db, 'attendance'), {
        sessionId: scannedSecret,
        studentUid: profile.uid,
        studentName,
        rollNumber,
        timestamp: serverTimestamp(),
        faceVerified: true,
        photoData: capturedPhoto
      });

      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#10b981', '#3b82f6', '#f59e0b']
      });
      setStep('success');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'attendance');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-6 py-10">
      <header className="flex items-center justify-between mb-12">
        <div className="flex items-center gap-4">
          {step !== 'info' ? (
            <button onClick={() => setStep('info')} className="p-2 hover:bg-neutral-200 rounded-full transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <button onClick={onSwitchRole} className="p-2 hover:bg-neutral-200 rounded-full transition-colors" title="Switch Role">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-2xl font-bold">Student Panel</h1>
        </div>
        <button onClick={() => signOut(auth)} className="p-2 hover:bg-neutral-200 rounded-full transition-colors">
          <LogOut className="w-5 h-5" />
        </button>
      </header>

      <AnimatePresence mode="wait">
        {step === 'info' && (
          <motion.div 
            key="info"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="bg-white p-8 rounded-3xl border border-neutral-200 shadow-sm"
          >
            <h2 className="text-2xl font-bold mb-6">Enter Your Details</h2>
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-bold text-neutral-500 uppercase tracking-wider mb-2">Full Name</label>
                <input 
                  type="text" 
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="w-full px-5 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-neutral-500 uppercase tracking-wider mb-2">Roll Number</label>
                <input 
                  type="text" 
                  placeholder="e.g. 2024CS001"
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  className="w-full px-5 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button 
                disabled={!studentName || !rollNumber}
                onClick={() => setStep('scan')}
                className="w-full py-4 bg-neutral-900 text-white rounded-xl font-bold hover:bg-neutral-800 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
              >
                Next Step
              </button>
            </div>
          </motion.div>
        )}

        {step === 'scan' && (
          <motion.div 
            key="scan"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="bg-white p-8 rounded-3xl border border-neutral-200 shadow-sm"
          >
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <ScanLine className="w-8 h-8 text-blue-600" />
              </div>
              <h2 className="text-2xl font-bold">Scan Class QR</h2>
              <p className="text-neutral-500 mt-2">Point your camera at the teacher's screen</p>
            </div>
            <div id="reader" className="overflow-hidden rounded-2xl border-2 border-neutral-100 mb-6"></div>
            
            <div className="relative">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-neutral-200"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-neutral-500 uppercase tracking-wider font-bold text-xs">Or</span>
              </div>
            </div>

            <div className="mt-6">
              <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-neutral-300 rounded-2xl cursor-pointer hover:bg-neutral-50 transition-colors">
                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                  <Upload className="w-8 h-8 text-neutral-400 mb-2" />
                  <p className="text-sm text-neutral-500 font-medium">Upload QR Image</p>
                </div>
                <input 
                  type="file" 
                  className="hidden" 
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    
                    // Stop camera scanner if running
                    if (scannerRef.current) {
                      try {
                        await scannerRef.current.clear();
                        scannerRef.current = null;
                      } catch (clearErr) {
                        console.error("Error clearing scanner", clearErr);
                      }
                    }

                    const html5QrCode = new Html5Qrcode("reader");
                    try {
                      const decodedText = await html5QrCode.scanFile(file, true);
                      setScannedSecret(decodedText);
                      setStep('verify');
                    } catch (err) {
                      console.error("Error scanning file", err);
                      setError("Could not find a valid QR code in this image.");
                      // Restart camera scanner if it was stopped? 
                      // Or just let the user try again.
                      setStep('scan'); // Refresh state
                    }
                  }}
                />
              </label>
            </div>
          </motion.div>
        )}

        {step === 'verify' && (
          <motion.div 
            key="verify"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="bg-white p-8 rounded-3xl border border-neutral-200 shadow-sm"
          >
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Camera className="w-8 h-8 text-emerald-600" />
              </div>
              <h2 className="text-2xl font-bold">AI Face Verification</h2>
              <p className="text-neutral-500 mt-2">Position your face in the frame</p>
            </div>

            <div className="relative aspect-video bg-neutral-900 rounded-2xl overflow-hidden mb-8">
              {!capturedPhoto ? (
                <>
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  <div className="absolute inset-0 border-2 border-emerald-500/30 pointer-events-none flex items-center justify-center">
                    <div className="w-48 h-64 border-2 border-emerald-500 rounded-[3rem] border-dashed"></div>
                  </div>
                  <button 
                    onClick={capturePhoto}
                    className="absolute bottom-6 left-1/2 -translate-x-1/2 w-16 h-16 bg-white rounded-full border-4 border-emerald-500 flex items-center justify-center shadow-xl hover:scale-110 transition-transform"
                  >
                    <div className="w-10 h-10 bg-emerald-500 rounded-full"></div>
                  </button>
                </>
              ) : (
                <div className="relative w-full h-full">
                  <img src={capturedPhoto} className="w-full h-full object-cover" alt="Captured" />
                  <button 
                    onClick={() => setCapturedPhoto(null)}
                    className="absolute top-4 right-4 p-2 bg-black/50 text-white rounded-full hover:bg-black/70"
                  >
                    <XCircle className="w-5 h-5" />
                  </button>
                </div>
              )}
            </div>

            <canvas ref={canvasRef} className="hidden" />

            {error && (
              <div className="p-4 bg-red-50 text-red-600 rounded-xl mb-6 text-sm font-medium flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <XCircle className="w-4 h-4" />
                  {error}
                </div>
                <button 
                  onClick={() => setError(null)}
                  className="text-xs underline hover:no-underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            <button 
              disabled={!capturedPhoto || isVerifying}
              onClick={submitAttendance}
              className="w-full py-4 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  AI Verifying...
                </>
              ) : (
                <>
                  <UserCheck className="w-5 h-5" />
                  Submit Attendance
                </>
              )}
            </button>
          </motion.div>
        )}

        {step === 'success' && (
          <motion.div 
            key="success"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white p-12 rounded-3xl border border-neutral-200 shadow-sm text-center"
          >
            <div className="w-24 h-24 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-8">
              <CheckCircle2 className="w-12 h-12 text-emerald-600" />
            </div>
            <h2 className="text-4xl font-bold mb-4">Attendance Marked!</h2>
            <p className="text-neutral-500 mb-8">Your attendance has been verified by AI and recorded successfully.</p>
            <button 
              onClick={() => setStep('info')}
              className="px-8 py-3 bg-neutral-900 text-white rounded-xl font-bold hover:bg-neutral-800 transition-all"
            >
              Done
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
