
// MIS FINANZAS PERSONALES
// Version 0.6.0
// Autenticacion y navegacion

import { createClient } from
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm";

import {
    SUPABASE_URL,
    SUPABASE_KEY
} from "./config.js";

const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_KEY,
    {
        auth: {
            persistSession: true,
            autoRefreshToken: true
        }
    }
);

// ELEMENTOS DE LA INTERFAZ

const loginScreen = document.getElementById("login-screen");
const appScreen = document.getElementById("app-screen");
const loginForm = document.getElementById("login-form");
const loginButton = document.getElementById("login-button");
const loginMessage = document.getElementById("login-message");
const logoutButton = document.getElementById("logout-button");

// CONTROL DE PANTALLAS

function mostrarAplicacion() {
    loginScreen.hidden = true;
    appScreen.hidden = false;
    loginForm.reset();
    mostrarPagina("inicio");
}

function mostrarLogin() {
    appScreen.hidden = true;
    loginScreen.hidden = false;
    loginButton.disabled = false;
    loginMessage.textContent =
        "Ingresa tus credenciales.";
}

// INICIO DE SESION

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    loginButton.disabled = true;
    loginMessage.textContent = "Verificando credenciales...";

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    try {
        const { data, error } =
            await supabase.auth.signInWithPassword({
                email,
                password
            });

        if (error || !data.session) {
            loginMessage.textContent =
                "No se pudo iniciar sesion. Verifica tus credenciales.";
            return;
        }

        mostrarAplicacion();

    } catch {
        loginMessage.textContent =
            "Error de conexion. Intenta nuevamente.";
    } finally {
        loginButton.disabled = false;
    }
});

// CIERRE DE SESION

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;

    try {
        const { error } = await supabase.auth.signOut();

        if (error) {
            alert("No se pudo cerrar la sesion.");
            return;
        }

        mostrarLogin();

    } catch {
        alert("Error de conexion.");
    } finally {
        logoutButton.disabled = false;
    }
});

// NAVEGACION ENTRE MODULOS

function mostrarPagina(nombre) {
    document.querySelectorAll(".page").forEach((pagina) => {
        pagina.hidden = pagina.id !== nombre;
    });

    document.querySelectorAll("[data-page]").forEach((boton) => {
        boton.classList.toggle(
            "active",
            boton.dataset.page === nombre
        );
    });
}

document.querySelectorAll("[data-page]").forEach((boton) => {
    boton.addEventListener("click", () => {
        mostrarPagina(boton.dataset.page);
    });
});

// PERIODO FINANCIERO ACTUAL

const periodo = document.getElementById("periodo");

const fecha = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit"
}).formatToParts(new Date());

const anio = fecha.find(p => p.type === "year").value;
const mes = fecha.find(p => p.type === "month").value;

periodo.value = `${anio}-${mes}`;

// CONTROL DE SESION

supabase.auth.onAuthStateChange((evento, sesion) => {
    if (sesion) {
        mostrarAplicacion();
    } else {
        mostrarLogin();
    }
});
