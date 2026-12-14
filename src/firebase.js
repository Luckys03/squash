import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { firebaseConfig } from "./firebase-config.js";

const useEmulators = import.meta.env.VITE_USE_EMULATORS === "true";

// The emulators accept any project id that starts with "demo-".
const app = initializeApp(useEmulators ? { ...firebaseConfig, apiKey: "demo-key", projectId: "demo-squash" } : firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}
