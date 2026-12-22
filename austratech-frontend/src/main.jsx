import Redirects from './components/Redirects';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Contact, Detail, Home, Listing, NotFound, Privacy, Team } from './pages/Pages';
import './styles.css';
import { Manage, Password } from './pages/Manage';
import { Login, Admin } from './pages/Admin';
import { Console } from './pages/Console';

function App(){return <BrowserRouter><Redirects/><Routes><Route path="login" element={<Login/>}/><Route path="admin" element={<Admin/>}/><Route path="admin/manage" element={<Manage/>}/><Route path="admin/console" element={<Console/>}/><Route path="forgot-password" element={<Password mode="forgot"/>}/><Route path="reset-password" element={<Password mode="reset"/>}/><Route element={<Layout/>}><Route index element={<Home/>}/><Route path="services" element={<Listing type="service" kind="service" eyebrow="WHAT WE DO / SERVICES" title="Capabilities for what comes next." description="From first idea to lasting impact, we bring the right thinking and technology together."/>}/><Route path="services/:slug" element={<Detail type="service" kind="services" back="/services"/>}/><Route path="portfolio" element={<Listing type="project" kind="project" eyebrow="SELECTED WORK / PORTFOLIO" title="Built to make a difference." description="A selection of challenges, collaborations and outcomes we're proud to be part of."/>}/><Route path="portfolio/:slug" element={<Detail type="project" kind="portfolio" back="/portfolio"/>}/><Route path="blog" element={<Listing type="blog-post" kind="blog" eyebrow="THINKING / INSIGHTS" title="Ideas for moving forward." description="Perspectives, practical thinking and stories from across the digital landscape."/>}/><Route path="blog/:slug" element={<Detail type="blog-post" kind="insights" back="/blog"/>}/><Route path="team" element={<Team/>}/><Route path="contact" element={<Contact/>}/><Route path="privacy" element={<Privacy/>}/><Route path="*" element={<NotFound/>}/></Route></Routes></BrowserRouter>}

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
