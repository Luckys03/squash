import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile, onAuthStateChanged,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect,
} from "firebase/auth";
import { auth } from "./firebase.js";
import { friendlyError } from "./util.js";

const form = document.querySelector("#auth-form");
const heading = document.querySelector("#auth-heading");
const nameField = document.querySelector(".register-only");
const submit = document.querySelector("#auth-submit");
const errorBox = document.querySelector("#auth-error");
const switchText = document.querySelector("#switch-text");
const switchButton = document.querySelector("#switch-mode");
const googleButton = document.querySelector("#google-signin");

let registering = false;
let busy = false;

onAuthStateChanged(auth, (user) => {
  if (user && !busy) window.location.replace("/");
});

function setMode(register) {
  registering = register;
  nameField.hidden = !register;
  heading.textContent = register ? "Create your account" : "Sign in to your workspace";
  submit.textContent = register ? "Create account" : "Sign in";
  switchText.textContent = register ? "Already have an account?" : "New here?";
  switchButton.textContent = register ? "Sign in" : "Create an account";
  form.password.autocomplete = register ? "new-password" : "current-password";
  showError("");
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

switchButton.addEventListener("click", () => setMode(!registering));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = form.name.value.trim();
  const email = form.email.value.trim();
  const password = form.password.value;

  if (registering && name.length < 2) return showError("Enter your name (at least 2 characters).");
  if (!/^\S+@\S+\.\S+$/.test(email)) return showError("Enter a valid email address.");
  if (password.length < 8) return showError("Password must be at least 8 characters.");

  busy = true;
  submit.disabled = true;
  showError("");
  try {
    if (registering) {
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(user, { displayName: name });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
    window.location.replace("/");
  } catch (error) {
    showError(friendlyError(error));
    busy = false;
    submit.disabled = false;
  }
});

// Google sign-in: a popup, falling back to a full-page redirect if the browser blocks popups.
googleButton.addEventListener("click", async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  busy = true;
  googleButton.disabled = true;
  showError("");
  try {
    await signInWithPopup(auth, provider);
    window.location.replace("/");
  } catch (error) {
    if (error.code === "auth/popup-blocked") return signInWithRedirect(auth, provider);
    if (error.code !== "auth/popup-closed-by-user" && error.code !== "auth/cancelled-popup-request") {
      showError(friendlyError(error));
    }
    busy = false;
    googleButton.disabled = false;
  }
});
