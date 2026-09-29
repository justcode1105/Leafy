import { initializeApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import type { Auth } from 'firebase/auth'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_API_KEY,
  authDomain: import.meta.env.VITE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_APP_ID,
  measurementId: import.meta.env.VITE_MEASUREMENT_ID,
}

const missingFirebaseValues = Object.entries(firebaseConfig)
  .filter(([, value]) => !value || value.startsWith('your_'))
  .map(([key]) => key)

export const firebaseConfigurationError = missingFirebaseValues.length
  ? `Missing Firebase client configuration: ${missingFirebaseValues.join(', ')}`
  : ''

export const firebaseApp = firebaseConfigurationError ? null : initializeApp(firebaseConfig)

export const firebaseAuth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null

export const googleProvider = new GoogleAuthProvider()
googleProvider.addScope('https://www.googleapis.com/auth/generative-language.retriever')
googleProvider.setCustomParameters({ prompt: 'select_account' })

export const signInWithGoogle = async () => {
  if (!firebaseAuth) {
    throw new Error(firebaseConfigurationError || 'Firebase is not configured for Google sign-in.')
  }

  return signInWithPopup(firebaseAuth, googleProvider)
}

export const signOutGoogle = async () => {
  if (!firebaseAuth) return
  await signOut(firebaseAuth)
}
