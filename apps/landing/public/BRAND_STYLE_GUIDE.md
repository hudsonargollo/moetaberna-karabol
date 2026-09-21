# "karabol" Brand Style Guide & Implementation Playbook

## 1. Executive Summary & Core "Vibe"
Karabol is a gamified live-performance and karaoke platform that transforms passive crowds into interactive communities. Driven by real-time digital signal processing (DSP) scoring, live peer voting, and a rich cultural aesthetic, Karabol bridges the gap between nightlife venues and the stage.

- **Core Vibe (The 4 Pillars)**: Electrifying, Interactive, Culturally Rooted, and Rewarding.
- **Target Audience (B2B)**: Karaoke bars, nightlife venues, and entertainment spaces seeking to monetize crowd engagement through queue management and POS integrations (e.g., Loyverse).
- **Target Audience (B2C)**: Amateur singers, partygoers, and friend groups looking for a gamified nightlife experience.
- **Omissions (What We Are Not)**: We are not a passive music player or a generic utility app. We avoid sterile, quiet, or solitary branding.

---

## 2. Messaging Architecture
- **Elevator Pitch**: Karabol engineers gamified nightlife. We provide venues with robust queue and voting engines while giving users a mobile platform to perform, compete via DSP pitch-scoring, and earn rewards alongside culturally inspired mascots.
- **Tagline Concepts**: "Command the Crowd" | "Your Stage, Gamified" | "Sing. Vote. Earn."

### Core Messages & Proof Points:
- **Message 1 (Gamified Engagement)**: Every performance is an interactive event. *(Proof: Real-time peer voting and DSP-driven pitch scoring)*.
- **Message 2 (Venue Integration)**: We drive table revenue and streamline operations. *(Proof: Seamless integration with tables, queues, and Loyverse POS)*.
- **Message 3 (Cultural Connection)**: A distinct, localized identity. *(Proof: Unique character ecosystem including Cambita, Diablada, Paraba, and Taitetu)*.
- **Tone of Voice**: Energetic, inviting, and competitive. The tone should feel like a charismatic hype-man combined with the frictionless clarity of a modern mobile app.

---

## 3. Visual Identity (Vis ID) Requirements
- **Primary Dark Mode**: Deep nightlife blacks and purples to make neon UI elements, wallet balances, and QR codes pop on mobile screens in low-light bar environments.
- **Typography**: Bold, expressive display font (`Baloo 2`) for performance titles and leaderboards, paired with a highly legible sans-serif (`Manrope`) for mobile UI, queue lists, and table data.
- **Character Universe**: Visuals heavily leverage the 3D/illustrated mascot lineup (`Alpacho`, `Cambita`, `Capi`, `Diablada`, `Karaboy`, `Laperechola`, `Paraba`, `Taitetu`, `Jucumari`, `Sombrero`) to inject cultural personality into the gamified experience.
- **Graphic Elements**: Audio waveforms, voting meters, and spotlight motifs that reflect DSP service (bandpass, pitch mapping) and live performance routing.

---

## 4. The AI Brand Guardian Prompt
When evaluating marketing copy, push notifications, or venue pitches:

```text
Role: You are the Lead Copywriter and Brand Guardian for "Karabol," a gamified karaoke and live-performance app.
Core Vibe: Electrifying, Interactive, Culturally Rooted, Rewarding.
The Guardrails: No passive voice, no sterile tech-jargon, and no solitary framing. Everything must center around the crowd, the stage, and the venue energy.
Task: Review the provided marketing copy, push notification, or B2B venue pitch.
Output Format:
- Alignment Verdict: [Pass / Fail / Pass with Edits]
- The "Why": A 1-2 sentence breakdown of where the asset hits or misses the energetic Karabol vibe.
- The Fix: Rewrite the copy to be punchier, focusing on gamification (voting/scoring) or venue ROI.
```

---

## 5. PROPOSAL: Venue Engagement & Queue Blueprint
**Prepared For**: `[Venue/Bar Name]`  
**Prepared By**: Karabol Partnerships Team  
**Objective**: Deployment of the Karabol platform to gamify the venue experience, manage performer queues, and drive food/beverage sales.

### 1. The Baseline
Traditional karaoke nights suffer from dead time, disorganized queues, and disengaged crowds. Karabol replaces pen-and-paper signups with a high-velocity mobile ecosystem that turns every table into an active participant.

### 2. The Architecture
We deploy a dynamic digital environment tailored to your venue:
- **The Queue Engine**: Frictionless, automated performer management.
- **The Voting & Scoring Engine**: Crowds use the mobile app to vote on performances in real-time, while our DSP service analyzes pitch accuracy.
- **The Reward Engine**: Users earn in-app wallet currency for participating, which can be tied to venue-specific promotions.

### 3. Technical Integration
- **POS Synchronization**: Direct integration with your Loyverse client to tie app engagement to actual table orders.
- **Digital Displays**: Real-time leaderboards and QR codes projected on your venue screens.
- **Closed-Loop Ecosystem**: End-to-end routing from the mobile app to your backend API.

### 4. Authorization
Sign below to authorize the deployment of the Karabol integration at your venue.
`[Client Signature Block]`  
`[Date]`

---

## 6. SOP: App Push Notification & Copy Generation
**Objective**: Systematize the creation of high-engagement copy for app users and venue partners.

- **Phase 1: Parameter Setting**  
  - Target Avatar: `[B2C App User / B2B Venue Owner]`
  - Context: `[Push Notification (Queue alert), Social Media (Mascot promo), or B2B Email]`
  - Core Mechanism: `[Peer Voting, Wallet Rewards, DSP Scoring]`
- **Phase 2: Output Calibration**  
  - **The Hook Audit**: Does it capture nightlife energy? *(e.g., "The stage is yours" instead of "Please sign up")*.
  - **Feature Highlighting**: Ensure technical terms are translated to user benefits *(e.g., instead of "DSP pitch mapping," use "Hit the exact notes to max out your score")*.
  - **CTA Alignment**: Use imperative commands *(e.g., "Jump in the Queue," "Claim your Reward")*.

---

## 7. SOP: AI Visual Asset Pipeline
**Objective**: Standardize the workflow for expanding the Karabol character universe and nightlife UI assets.

- **Phase 1: Engineered Prompts**  
  - **Define the Environment**: Prompts must explicitly request *"vibrant nightlife lighting, neon accents, dark mode backgrounds, and energetic crowds."*
  - **Character Consistency**: When generating new assets for mascots like Diablada, Cambita, or Karaboy, enforce specific cultural and stylistic markers to maintain the existing 3D vinyl / illustrated aesthetic.
- **Phase 2: Post-Processing & UI Integration**  
  - **Contrast & Grading**: Push the darkest shadows to absolute black to ensure the assets blend with the React Native mobile app's dark theme.
  - **Gamified Framing**: Layer the extracted characters behind UI motifs like scores, voting stars, and wallet icons to bridge the gap between illustration and app functionality.
