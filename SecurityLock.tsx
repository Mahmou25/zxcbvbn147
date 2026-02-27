import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

// --- Crypto Helpers (Synced with App.tsx) ---
const getInternalKey = () => atob('U0FMRVMtU1lTVEVNLVNFQ1VSRS1LRVktVjEtMjAyNC1GVUxMLUFFUw==');
const INTERNAL_ENCRYPTION_KEY = getInternalKey();

const MAGIC_ENC_PREFIX = 'ENC:';
const MAGIC_HSH_PREFIX = 'HSH:';

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    bytes.forEach((byte) => binary += String.fromCharCode(byte));
    return window.btoa(binary);
};

const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
    const binary_string = window.atob(base64);
    const len = binary_string.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binary_string.charCodeAt(i);
    }
    return bytes.buffer;
};

const getCryptoKey = async (password: string, salt: Uint8Array) => {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );
    return crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: salt,
            iterations: 100000,
            hash: 'SHA-256',
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
    );
};

const hashData = async (data: string): Promise<string> => {
    const encoder = new TextEncoder();
    const pepper = "SALES-SYSTEM-PEPPER-V1-2024"; // Additional secret layer
    const dataBuffer = encoder.encode(data + pepper);
    const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hash;
};

const encryptData = async (data: string, password: string): Promise<string> => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await getCryptoKey(password, salt);
    const encryptedContent = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        new TextEncoder().encode(data)
    );

    const combined = new Uint8Array(salt.length + iv.length + encryptedContent.byteLength);
    combined.set(salt, 0);
    combined.set(iv, salt.length);
    combined.set(new Uint8Array(encryptedContent), salt.length + iv.length);

    return MAGIC_ENC_PREFIX + arrayBufferToBase64(combined.buffer);
};

const decryptData = async (encryptedDataStr: string, password: string): Promise<string> => {
    try {
        let salt: ArrayBuffer;
        let iv: ArrayBuffer;
        let ciphertext: ArrayBuffer;

        if (encryptedDataStr.startsWith(MAGIC_ENC_PREFIX)) {
            const base64 = encryptedDataStr.slice(MAGIC_ENC_PREFIX.length);
            const combined = new Uint8Array(base64ToArrayBuffer(base64));
            salt = combined.slice(0, 16).buffer;
            iv = combined.slice(16, 28).buffer;
            ciphertext = combined.slice(28).buffer;
        } else {
            // Fallback for old JSON format
            const parsed = JSON.parse(encryptedDataStr);
            salt = base64ToArrayBuffer(parsed.salt);
            iv = base64ToArrayBuffer(parsed.iv);
            ciphertext = base64ToArrayBuffer(parsed.ciphertext);
        }

        const key = await getCryptoKey(password, new Uint8Array(salt));
        const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: new Uint8Array(iv) },
            key,
            ciphertext
        );
        return new TextDecoder().decode(decrypted);
    } catch (error) {
        throw new Error("فشل فك التشفير.");
    }
};

const availableColors = [
    { id: 'red', name: 'أحمر', bg: 'bg-red-500' },
    { id: 'blue', name: 'أزرق', bg: 'bg-blue-500' },
    { id: 'green', name: 'أخضر', bg: 'bg-green-500' },
    { id: 'yellow', name: 'أصفر', bg: 'bg-yellow-400' },
    { id: 'purple', name: 'بنفسجي', bg: 'bg-purple-500' },
    { id: 'orange', name: 'برتقالي', bg: 'bg-orange-500' },
    { id: 'pink', name: 'وردي', bg: 'bg-pink-500' },
    { id: 'teal', name: 'تركواز', bg: 'bg-teal-500' },
];

const arabicNumbersMap: { [key: string]: string } = {
    'واحد': '1', 'اثنان': '2', 'تنين': '2', 'ثلاثة': '3', 'تلاتة': '3', 'اربعة': '4', 'أربعة': '4',
    'خمسة': '5', 'ستة': '6', 'سبعة': '7', 'ثمانية': '8', 'تمانية': '8', 'تسعة': '9', 'صفر': '0',
    'one': '1', 'two': '2', 'three': '3', 'four': '4', 'five': '5', 'six': '6', 'seven': '7', 'eight': '8', 'nine': '9', 'zero': '0'
};

interface SecurityLockProps {
    title: string;
    storageKey: string;
    onUnlockSuccess: () => void;
}

const SecurityLock: React.FC<SecurityLockProps> = ({ title, storageKey, onUnlockSuccess }) => {
    type View = 'login' | 'verifyCurrent' | 'setNew';

    const [password, setPassword] = useState<{ numbers: string; colors: string[] } | null>(null);
    const [passwordHash, setPasswordHash] = useState<string | null>(null);
    const [view, setView] = useState<View>('login');
    const [isInitialSetup, setIsInitialSetup] = useState<boolean>(false);

    const [numberInput, setNumberInput] = useState('');
    const [selectedColors, setSelectedColors] = useState<string[]>([]);

    const [newNumberInput, setNewNumberInput] = useState('');
    const [newSelectedColors, setNewSelectedColors] = useState<string[]>([]);

    const [confirmNumberInput, setConfirmNumberInput] = useState('');
    const [confirmSelectedColors, setConfirmSelectedColors] = useState<string[]>([]);

    const [error, setError] = useState('');
    const [shake, setShake] = useState(false);
    const [isListening, setIsListening] = useState(false);

    const [failedAttempts, setFailedAttempts] = useState(0);
    const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
    const [secondsRemaining, setSecondsRemaining] = useState(0);

    const navigate = useNavigate();
    const activeInputRef = useRef<HTMLInputElement>(null);

    // Decrypt on mount
    useEffect(() => {
        const boot = async () => {
            const raw = localStorage.getItem(storageKey);
            if (!raw) {
                setView('setNew');
                setIsInitialSetup(true);
                return;
            }
            try {
                if (raw.startsWith(MAGIC_HSH_PREFIX)) {
                    setPasswordHash(raw.slice(MAGIC_HSH_PREFIX.length));
                } else if (raw.startsWith(MAGIC_ENC_PREFIX)) {
                    const decrypted = await decryptData(raw, INTERNAL_ENCRYPTION_KEY);
                    setPassword(JSON.parse(decrypted));
                } else if (raw.startsWith('{')) {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        if (parsed.isHashed) {
                            setPasswordHash(parsed.hash);
                        } else if (parsed.isEncrypted) {
                            const decrypted = await decryptData(raw, INTERNAL_ENCRYPTION_KEY);
                            setPassword(JSON.parse(decrypted));
                        } else {
                            // Very old plain text
                            setPassword(parsed);
                        }
                    }
                } else {
                    // Possible old hash format without prefix if it was just a raw hex string
                    setPasswordHash(raw);
                }
            } catch (e) {
                setPassword(null);
                setPasswordHash(null);
                setView('setNew');
                setIsInitialSetup(true);
            }
        };
        boot();
    }, [storageKey]);

    // Check for existing lockout on mount
    useEffect(() => {
        const lockout = localStorage.getItem('securityLockout');
        if (lockout) {
            const expiry = parseInt(lockout);
            if (expiry > Date.now()) {
                setLockoutUntil(expiry);
                setSecondsRemaining(Math.ceil((expiry - Date.now()) / 1000));
            } else {
                localStorage.removeItem('securityLockout');
            }
        }
    }, []);

    // Lockout timer logic
    useEffect(() => {
        if (lockoutUntil) {
            const timer = setInterval(() => {
                const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
                if (remaining <= 0) {
                    setLockoutUntil(null);
                    setSecondsRemaining(0);
                    setFailedAttempts(0);
                    localStorage.removeItem('securityLockout');
                    clearInterval(timer);
                } else {
                    setSecondsRemaining(remaining);
                }
            }, 1000);
            return () => clearInterval(timer);
        }
    }, [lockoutUntil]);

    useEffect(() => {
        if (!(view === 'setNew' && isInitialSetup)) {
            activeInputRef.current?.focus();
        }
    }, [view, isInitialSetup]);

    const triggerShake = () => {
        setShake(true);
        setTimeout(() => setShake(false), 820);
    };

    const handleClear = useCallback(() => {
        setNumberInput('');
        setSelectedColors([]);
        setNewNumberInput('');
        setNewSelectedColors([]);
        setConfirmNumberInput('');
        setConfirmSelectedColors([]);
        setError('');
        activeInputRef.current?.focus();
    }, []);

    const startVoiceRecognition = (setNumInput: (val: string) => void) => {
        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            alert("متصفحك لا يدعم التعرف على الصوت.");
            return;
        }

        const recognition = new SpeechRecognition();
        recognition.lang = 'ar-SA';
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => setIsListening(true);
        recognition.onend = () => setIsListening(false);

        recognition.onresult = (event: any) => {
            const transcript = event.results[0][0].transcript.toLowerCase();
            const words = transcript.split(/\s+/);
            let resultDigits = "";

            for (const word of words) {
                if (arabicNumbersMap[word]) {
                    resultDigits += arabicNumbersMap[word];
                } else if (!isNaN(parseInt(word))) {
                    resultDigits += word;
                }
            }

            const cleanDigits = resultDigits.replace(/[^0-9]/g, '').slice(0, 4);
            if (cleanDigits) {
                setNumInput(cleanDigits);
                setError('');
            } else {
                setError('لم نتمكن من التعرف على الأرقام. حاول مرة أخرى.');
            }
        };

        recognition.onerror = () => {
            setIsListening(false);
            setError('خطأ في الاتصال بالميكروفون.');
        };

        recognition.start();
    };

    const handleUnlock = async () => {
        if (lockoutUntil) return;
        if (!password && !passwordHash) return;

        let isMatch = false;
        const currentInput = JSON.stringify({ numbers: numberInput, colors: selectedColors });

        if (passwordHash) {
            const incomingHash = await hashData(currentInput);
            isMatch = incomingHash === passwordHash;
        } else if (password) {
            isMatch = numberInput === password.numbers && JSON.stringify(selectedColors) === JSON.stringify(password.colors);
            // Migration: Convert to hash on next success
            if (isMatch) {
                const cleanHash = await hashData(currentInput);
                const storedValue = MAGIC_HSH_PREFIX + cleanHash;
                const hashedData = { isHashed: true, hash: cleanHash }; // Keep internal state clean
                window.localStorage.setItem(storageKey, JSON.stringify(hashedData));
                setPasswordHash(cleanHash);
                setPassword(null);
            }
        }

        if (isMatch) {
            setFailedAttempts(0);
            localStorage.removeItem('securityLockout');
            onUnlockSuccess();
        } else {
            const newFailedCount = failedAttempts + 1;
            setFailedAttempts(newFailedCount);

            if (newFailedCount >= 3) {
                const lockTime = Date.now() + 30000;
                setLockoutUntil(lockTime);
                setSecondsRemaining(30);
                localStorage.setItem('securityLockout', lockTime.toString());
                setError('تم حظر المحاولات لمدة 30 ثانية بسبب تكرار الخطأ.');
            } else {
                setError(`الرمز غير صحيح. بقيت ${3 - newFailedCount} محاولات.`);
            }

            triggerShake();
            setTimeout(handleClear, 820);
        }
    };

    const handleVerify = async () => {
        if (lockoutUntil) return;
        if (!password && !passwordHash) return;

        let isMatch = false;
        if (passwordHash) {
            const incomingHash = await hashData(JSON.stringify({ numbers: numberInput, colors: selectedColors }));
            isMatch = incomingHash === passwordHash;
        } else if (password) {
            isMatch = numberInput === password.numbers && JSON.stringify(selectedColors) === JSON.stringify(password.colors);
        }

        if (isMatch) {
            setFailedAttempts(0);
            localStorage.removeItem('securityLockout');
            setView('setNew');
            handleClear();
        } else {
            const newFailedCount = failedAttempts + 1;
            setFailedAttempts(newFailedCount);

            if (newFailedCount >= 3) {
                const lockTime = Date.now() + 30000;
                setLockoutUntil(lockTime);
                setSecondsRemaining(30);
                localStorage.setItem('securityLockout', lockTime.toString());
                setError('تم حظر المحاولات لمدة 30 ثانية بسبب تكرار الخطأ.');
            } else {
                setError(`الرمز الحالي غير صحيح. بقيت ${3 - newFailedCount} محاولات.`);
            }

            triggerShake();
            setTimeout(handleClear, 820);
        }
    };

    const handleSaveNewPassword = () => {
        if (!newNumberInput.trim() && newSelectedColors.length === 0) {
            setError('الرجاء إدخال رمز (نص أو ألوان).');
            triggerShake();
            return;
        }
        if (newNumberInput !== confirmNumberInput || JSON.stringify(newSelectedColors) !== JSON.stringify(confirmSelectedColors)) {
            setError('الرمزان غير متطابقين.');
            triggerShake();
            return;
        }

        const save = async () => {
            try {
                const newPass = { numbers: newNumberInput, colors: newSelectedColors };
                const cleanHash = await hashData(JSON.stringify(newPass));
                const storedHash = MAGIC_HSH_PREFIX + cleanHash;

                window.localStorage.setItem(storageKey, storedHash);
                setPasswordHash(cleanHash);
                setPassword(null);

                if (isInitialSetup) {
                    onUnlockSuccess();
                } else {
                    setView('login');
                }
                setIsInitialSetup(false);
                handleClear();
            } catch (e) {
                setError('فشل في حفظ البيانات المشفرة.');
            }
        };
        save();
    };

    const renderInputSection = (title: string, num: string, setNum: (v: string) => void, cols: string[], setCols: React.Dispatch<React.SetStateAction<string[]>>) => (
        <div className="space-y-4">
            <h3 className="text-lg font-semibold text-slate-300">{title}</h3>
            <div className="flex gap-2">
                <input
                    ref={activeInputRef}
                    type="password"
                    value={num}
                    disabled={lockoutUntil !== null}
                    onChange={(e) => setNum(e.target.value)}
                    className="flex-grow p-3 bg-slate-700 border border-slate-600 rounded-lg text-2xl font-mono text-center tracking-widest focus:ring-2 focus:ring-cyan-500 outline-none disabled:opacity-50"
                    placeholder="ادخل النص هنا..."
                />
                <button
                    onClick={() => startVoiceRecognition(setNum)}
                    disabled={lockoutUntil !== null}
                    className={`p-3 rounded-lg transition-all ${isListening ? 'bg-red-500 animate-pulse' : 'bg-slate-700 hover:bg-slate-600'} text-white disabled:opacity-50`}
                    title="قل الرمز صوتياً"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-20a3 3 0 013 3v5a3 3 0 01-3 3 3 3 0 01-3-3V6a3 3 0 013-3z" />
                    </svg>
                </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
                {availableColors.map(c => (
                    <button
                        key={c.id}
                        disabled={lockoutUntil !== null}
                        onClick={() => setCols([...cols, c.id])}
                        className={`h-12 rounded-lg ${c.bg} transition-all hover:scale-105 disabled:opacity-20`}
                    />
                ))}
            </div>
            {cols.length > 0 && lockoutUntil === null && (
                <button onClick={() => setCols([])} className="w-full text-sm text-slate-400 hover:text-white underline">مسح الألوان</button>
            )}
        </div>
    );

    const renderDisplay = (num: string, cols: string[]) => (
        <div className="bg-slate-900/50 p-4 rounded-xl mb-6 flex flex-col items-center gap-3">
            <div className="flex flex-wrap justify-center gap-2 max-w-full">
                {num.split('').map((_, i) => (
                    <div key={i} className="w-8 h-8 bg-slate-700 rounded flex items-center justify-center text-xl font-bold text-cyan-400">
                        •
                    </div>
                ))}
                {num.length === 0 && <div className="text-slate-600 italic text-sm">لا يوجد نص</div>}
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-full">
                {cols.map((colorId, i) => (
                    <div key={i} className={`w-8 h-2 rounded ${availableColors.find(c => c.id === colorId)?.bg || 'bg-slate-700'}`} />
                ))}
                {cols.length === 0 && <div className="text-slate-600 italic text-sm">لا توجد ألوان</div>}
            </div>
        </div>
    );

    return (
        <div className={`flex justify-center items-center h-full ${shake ? 'animate-shake' : ''}`}>
            <div className="bg-slate-800 p-8 rounded-2xl border border-slate-700 w-full max-w-md shadow-2xl">
                <h1 className="text-2xl font-bold text-cyan-400 mb-6 text-center">{view === 'setNew' ? 'إعداد رمز جديد' : title}</h1>

                {view === 'login' && (
                    <div className="space-y-6">
                        {renderDisplay(numberInput, selectedColors)}
                        {error && <p className="text-red-400 text-sm text-center">{error}</p>}
                        {renderInputSection("أدخل الرمز الحالي", numberInput, setNumberInput, selectedColors, setSelectedColors)}
                        <div className="flex flex-col items-center mt-6">
                            <button
                                onClick={handleUnlock}
                                disabled={(!numberInput && selectedColors.length === 0) || lockoutUntil !== null}
                                className={`w-full py-4 rounded-xl font-bold text-lg transition-all transform active:scale-95 shadow-lg ${lockoutUntil !== null
                                    ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                                    : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white'
                                    }`}
                            >
                                {lockoutUntil !== null ? `برجاء الانتظار (${secondsRemaining} ثانية)` : 'فتح'}
                            </button>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => navigate(-1)} className="flex-1 bg-slate-700 py-2 rounded-lg text-white">رجوع</button>
                            <button onClick={() => { setView('verifyCurrent'); handleClear(); }} disabled={lockoutUntil !== null} className="flex-1 bg-amber-600/20 text-amber-400 py-2 rounded-lg text-sm disabled:opacity-20">تغيير الرمز</button>
                        </div>
                    </div>
                )}

                {view === 'verifyCurrent' && (
                    <div className="space-y-6">
                        <p className="text-slate-400 text-center text-sm">أدخل الرمز الحالي أولاً لتتمكن من تغييره</p>
                        {renderDisplay(numberInput, selectedColors)}
                        {renderInputSection("تأكيد الرمز الحالي", numberInput, setNumberInput, selectedColors, setSelectedColors)}
                        <div className="flex flex-col items-center mt-6">
                            <button
                                onClick={handleVerify}
                                disabled={(!numberInput && selectedColors.length === 0) || lockoutUntil !== null}
                                className={`w-full py-4 rounded-xl font-bold text-lg transition-all transform active:scale-95 shadow-lg ${lockoutUntil !== null
                                    ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                                    : 'bg-amber-600 hover:bg-amber-700 text-white'
                                    }`}
                            >
                                {lockoutUntil !== null ? `برجاء الانتظار (${secondsRemaining} ثانية)` : 'تحقق'}
                            </button>
                            <button onClick={() => setView('login')} className="mt-4 text-slate-400 hover:text-white underline underline-offset-4">إلغاء</button>
                        </div>
                    </div>
                )}

                {view === 'setNew' && (
                    <div className="space-y-8">
                        <div className="space-y-4">
                            {renderDisplay(newNumberInput, newSelectedColors)}
                            {renderInputSection("الرمز الجديد", newNumberInput, setNewNumberInput, newSelectedColors, setNewSelectedColors)}
                        </div>
                        <div className="border-t border-slate-700 pt-6 space-y-4">
                            {renderDisplay(confirmNumberInput, confirmSelectedColors)}
                            {renderInputSection("تأكيد الرمز الجديد", confirmNumberInput, setConfirmNumberInput, confirmSelectedColors, setConfirmSelectedColors)}
                        </div>
                        <button onClick={handleSaveNewPassword} className="w-full bg-green-600 py-3 rounded-xl font-bold text-white hover:bg-green-700">حفظ</button>
                    </div>
                )}
            </div>
            <style>{`
                @keyframes shake { 10%, 90% { transform: translate3d(-1px, 0, 0); } 20%, 80% { transform: translate3d(2px, 0, 0); } 30%, 50%, 70% { transform: translate3d(-4px, 0, 0); } 40%, 60% { transform: translate3d(4px, 0, 0); } }
                .animate-shake { animation: shake 0.8s both; }
            `}</style>
        </div>
    );
};

export default SecurityLock;
