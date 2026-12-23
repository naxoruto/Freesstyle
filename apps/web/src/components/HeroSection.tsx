"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import left from "@/assets/mc_left.webp";
import right from "@/assets/mc_right.webp";

type Props = { onJoin: () => void; onCreate: () => void };

export default function HeroSection({onJoin, onCreate}: Props) {
  const [open, setOpen] = useState(false);
  const help = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  function closeMenu() {
    if (open) toggle.current?.focus();
    setOpen(false);
  }
  function showHelp() {
    closeMenu();
    help.current?.showModal();
  }

  return <div className="arena-v2" onKeyDown={event => {
    if (event.key === "Escape") closeMenu();
  }}>
    <header>
      <Link href="/" aria-label="Freestyle Arena · Inicio"><Image src="/brand/fa-wordmark.svg" width={155} height={45} priority alt="Freestyle Arena"/></Link>
      <button ref={toggle} id="menu" aria-expanded={open} aria-controls="arena-nav" onClick={()=>setOpen(!open)}>Menú ☰</button>
      <nav id="arena-nav" aria-label="Principal" className={open?"open":""}>
        <Link href="/">Inicio</Link>
        <Link href="/juegos/freestyler">Jugar</Link>
        <button onClick={showHelp}>Cómo jugar</button>
        <Link href="/tournament">Torneos</Link>
        <button className="nav-entry" onClick={onJoin}>Entrar con código</button>
      </nav>
    </header>
    <section className="arena-stage" onClick={closeMenu} onPointerMove={event=>{
      if(event.pointerType!=="mouse")return;
      const shift=(event.clientX/window.innerWidth-.5)*18;
      event.currentTarget.style.setProperty("--shift",shift+"px");
    }} onPointerLeave={event=>event.currentTarget.style.removeProperty("--shift")}>
      <div className="stage" aria-hidden="true">
        <Image className="mc left" src={left} alt="" priority unoptimized/>
        <Image className="mc right" src={right} alt="" priority unoptimized/>
      </div>
      <div className="hero">
        <div className="label">Freestyle en vivo</div>
        <h1>Tu turno. <span>Tu arena.</span></h1>
        <p>Dos MC. Un escenario. Tú armas la batalla.</p>
        <div className="buttons">
          <button className="red" aria-label="Crear sala de batalla" onClick={onCreate}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg>Crear sala
          </button>
          <button className="blue" aria-label="Unirse a batalla" onClick={onJoin}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v16h-6M3 12h12m-5-5 5 5-5 5"/></svg>Unirme con código
          </button>
        </div>
        <Link className="cup" href="/tournament">Organizar torneo <span>↗</span></Link>
      </div>
      <footer>Freestyle Arena <button onClick={showHelp}>Guía rápida ⓘ</button></footer>
    </section>
    <dialog ref={help} aria-labelledby="arena-help">
      <div className="row"><small>Freestyle Arena</small><button aria-label="Cerrar" onClick={()=>help.current?.close()}>✕</button></div>
      <h2 id="arena-help">Cómo jugar</h2>
      <p><strong>Organiza.</strong> Elige Crear sala para configurar un 1vs1 o un torneo. Comparte el código con tu grupo y las invitaciones privadas con cada juez.</p>
      <p><strong>Participa.</strong> Si tienes un código, entra con tu alias. Si te invitaron como juez, abre tu enlace personal.</p>
      <p>El host dirige los turnos y el jurado decide el resultado.</p>
      <button className="go" onClick={onCreate}>Crear sala</button>
    </dialog>
  </div>;
}
