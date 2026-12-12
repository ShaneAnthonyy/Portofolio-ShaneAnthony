const cryptoNerBanner = "/projects/heuristic-960.webp";
const EmotNLPBanner = "/projects/emotion-960.webp";
const footfitBanner = "/projects/footfit-960.webp";
const DevPathBanner = "/projects/devpath-960.webp";
const TixConzerBanner = "/projects/tixconzer-960.webp";
const SinefolisBanner = "/projects/sinefolis-960.webp";
const AetherVisionBanner = "/projects/aether-vision-960.webp";

export const profile = {
  name: 'Shane Anthony',
  role: 'Software Developer',
  location: 'Tangerang, Indonesia',
  cvUrl: '/Shane-Anthony-CV.pdf',
}

export const stats = [
  { label: 'Projects', value: '7' },
  { label: 'Skills', value: '34' },
  { label: 'GPA / 4.00', value: '3.48' },
]

export const about = {
  summary: `Computer Science student at BINUS University specializing in Artificial Intelligence, with hands-on experience in frontend development using React.js, JavaScript, and Tailwind CSS. Experienced in building responsive applications and developing machine learning and NLP research projects. Seeking a Software Developer Internship to apply technical and problem-solving skills in real-world software development.`,
  education: [
    {
      period: '2021 — 2024',
      school: 'SMAKN Anglo Lippo Cikarang, Bekasi',
      detail: 'Natural Science',
      note: 'Final Score 84 / 100',
    },
    {
      period: '2024 — Present',
      school: 'Bina Nusantara University, Tangerang',
      detail: 'Computer Science - Artificial Intelligence',
      note: 'GPA 3.48 / 4.00',
    },
  ],
  languages: [
    { name: 'Indonesian', level: 'Native' },
    { name: 'English', level: 'Advanced' },
  ],
}

export const skillGroups = [
  {
    label: 'Frontend Development',
    items: [
      { name: 'HTML', tier: 'intermediate' },
      { name: 'CSS', tier: 'intermediate' },
      { name: 'JavaScript', tier: 'amateur' },
      { name: 'React', tier: 'intermediate' },
      { name: 'Tailwind CSS', tier: 'amateur' },
      { name: 'Three.js', tier: 'amateur' },
      { name: 'WebGL', tier: 'amateur' },
      { name: 'GSAP', tier: 'amateur' },
    ],
  },
  {
    label: 'Backend Development',
    items: [
      { name: 'Python', tier: 'intermediate' },
      { name: 'C', tier: 'intermediate' },
      { name: 'PHP', tier: 'amateur' },
      { name: 'Java', tier: 'amateur' },
      { name: 'MySQL', tier: 'amateur' },
    ],
  },
  {
    label: 'Tools & Frameworks',
    items: [
      { name: 'Visual Studio Code', tier: 'intermediate' },
      { name: 'Figma', tier: 'intermediate' },
      { name: 'Git', tier: 'amateur' },
      { name: 'GitHub', tier: 'amateur' },
      { name: 'Laravel', tier: 'amateur' },
      { name: 'Vite', tier: 'amateur' },
      { name: 'phpMyAdmin', tier: 'amateur' },
      { name: 'Vercel', tier: 'amateur' },
      { name: 'Cloudflare', tier: 'amateur' },
    ],
  },
  {
    label: 'Artificial Intelligence',
    items: [
      { name: 'Machine Learning', tier: 'amateur' },
      { name: 'Deep Learning', tier: 'amateur' },
      { name: 'PyTorch', tier: 'amateur' },
      { name: 'Scikit-learn', tier: 'amateur' },
      { name: 'Natural Language Processing', tier: 'amateur' },
      { name: 'Computer Vision', tier: 'amateur' },
      { name: 'OpenCV', tier: 'amateur' },
      { name: 'CRF', tier: 'amateur' },
      { name: 'UMAP', tier: 'amateur' },
      { name: 'K-Means', tier: 'amateur' },
    ],
  },
  {
    label: 'Professional Skills',
    items: [
      { name: 'Problem solving', tier: 'intermediate' },
      { name: 'Teamwork', tier: 'intermediate' },
    ],
  },
]

const sinefolisPrototypeUrl =
  'https://embed.figma.com/proto/P2vxSJILHFHnUkpAbvp4Dt/HCI?scaling=scale-down&content-scaling=fixed&page-id=0%3A1&node-id=2-39&starting-point-node-id=83%3A2192&show-proto-sidebar=1&embed-host=share'

export const projects = [
  {
    title: 'Sinefolis — Cinema UI Web Prototype',
    role: 'Individual Project',
    year: '2024',
    description: 'A responsive cinema UI prototype for browsing, schedules, and booking flows.',
    banner: SinefolisBanner,
    detail: {
      overview:
        'User interface web prototype for Sinefolis Cinema, built for a Human-Computer Interaction project — responsive, interactive browsing, schedule, and booking flows prototyped in Figma then built client-side.',
    },
    technology: {
      groups: [
        { title: 'Built with', items: ['HTML', 'CSS', 'JavaScript'] },
        { title: 'Design', items: ['Figma'] },
      ],
    },
    links: {
      github: 'https://github.com/ShaneAnthonyy/Sinefolis',
      prototype: sinefolisPrototypeUrl,
    },
    featured: true,
  },
  {
    title: 'Heuristic-Augmented Denoising in Distant Supervision for Crypto Assets NER',
    role: 'Team Project',
    year: '2026',
    description:
      'NER system for Indonesian Twitter/X using IndoBERTweet-CRF, achieving an F1-score of 85.41%.',
    banner: cryptoNerBanner,
    detail: {
      overview:
        'This research project develops a Named Entity Recognition (NER) pipeline for identifying cryptocurrency assets in Indonesian-language Twitter/X text, addressing noisy social media language, high out-of-vocabulary rates, and limited domain-specific annotated data.',
      sections: [
        {
          type: 'methodology',
          title: 'Methodology',
          items: [
            {
              number: '01',
              title: 'Distant Supervision',
              text: 'A Local Knowledge Base derived from CoinGecko is used to generate a Silver Standard containing 25,726 tweets.',
            },
            {
              number: '02',
              title: 'Heuristic-Augmented Denoising',
              text: 'Heuristic rules are introduced to reduce noisy labels caused by lexically ambiguous cryptocurrency terms.',
            },
            {
              number: '03',
              title: 'Hybrid Fine-Tuning',
              text: 'The resulting model is fine-tuned using a manually annotated Gold Standard of 1,461 tweets.',
            },
          ],
        },
        {
          type: 'results',
          title: 'Results',
          metrics: [
            { value: '83.28%', label: 'Precision' },
            { value: '87.65%', label: 'Recall' },
            { value: '85.41%', label: 'F1 Score' },
          ],
        },
        {
          type: 'insights',
          title: 'Ablation Findings',
          items: [
            { text: 'Hybrid fine-tuning contributed 26.36 F1 points.' },
            { text: 'Distant supervision contributed 5.19 F1 points.' },
            { text: 'Heuristic denoising contributed 1.25 F1 points.' },
            { text: 'The CRF layer was indistinguishable from a softmax head under the evaluated single-type schema.' },
          ],
        },
      ],
    },
    technology: {
      groups: [
        { title: 'Model', items: ['IndoBERTweet', 'CRF'] },
        { title: 'Methods', items: ['Distant Supervision', 'Heuristic Denoising'] },
        { title: 'Evaluation', items: ['5-Fold Cross-Validation', 'Bootstrap Resampling'] },
      ],
    },
    links: {
      github: 'https://github.com/SauHin/crypto-ner-indobertweet-crf',
      paper: '/papers/crypto-ner-icimcis.pdf',
    },
  },
  {
    title: 'A Comparative Study of NLP Models for Emotion Classification on Indonesian-Language Twitter Text',
    role: 'Team Project',
    year: '2026',
    description:
      'Comparative NLP study on Indonesian Twitter/X, with IndoBERTweet achieving the best Macro F1-score of 0.76.',
    banner: EmotNLPBanner,
    detail: {
      overview:
        'This research project investigates how different NLP model families perform on noisy and highly imbalanced Indonesian-language Twitter/X text. Using the EmoT dataset from IndoNLU, the study compares classical machine learning models, a sequential BiLSTM architecture, and pretrained transformer models to identify the most effective approach for emotion classification.',
      sections: [
        {
          type: 'approach',
          title: 'Approach',
          items: [
            {
              number: '01',
              title: 'Classical Machine Learning',
              text: 'Complement Naive Bayes (CNB), Support Vector Machine (SVM), and Random Forest were evaluated as traditional machine learning baselines.',
            },
            {
              number: '02',
              title: 'BiLSTM',
              text: 'A Bidirectional Long Short-Term Memory model was trained using FastText embeddings to capture sequential patterns in Indonesian social media text.',
            },
            {
              number: '03',
              title: 'Transformer Models',
              text: 'IndoBERT and Twitter-specific IndoBERTweet were evaluated to measure the impact of domain-specific pretraining on downstream emotion classification.',
            },
          ],
        },
        {
          type: 'dataset',
          title: 'Dataset',
          text: 'The study uses the EmoT dataset from IndoNLU, containing 4,401 Indonesian-language social media samples across five emotion classes.',
        },
        {
          type: 'results',
          title: 'Results',
          metrics: [
            { value: '0.76', label: 'IndoBERTweet Macro F1' },
            { value: '0.70', label: 'IndoBERT Macro F1' },
            { value: '0.69', label: 'CNB Macro F1' },
            { value: '0.67', label: 'SVM Macro F1' },
            { value: '0.64', label: 'Random Forest Macro F1' },
            { value: '0.63', label: 'BiLSTM Macro F1' },
            { value: '0.0066', label: "McNemar's Test p-value" },
          ],
        },
        {
          type: 'insights',
          title: 'Key Findings',
          items: [
            { text: 'Domain similarity between pretraining data and the target task had a stronger effect than model parameter size.' },
            { text: 'CNB provided a stronger baseline than BiLSTM under limited and imbalanced data conditions.' },
            { text: "IndoBERTweet significantly outperformed CNB according to McNemar's Test." },
          ],
        },
      ],
    },
    technology: {
      groups: [
        {
          title: 'Models',
          items: ['Complement Naive Bayes (CNB)', 'SVM', 'Random Forest', 'BiLSTM', 'IndoBERT', 'IndoBERTweet'],
        },
        { title: 'Embeddings', items: ['FastText'] },
        { title: 'Dataset', items: ['EmoT (IndoNLU)'] },
      ],
    },
    links: { github: 'https://github.com/SauHin/emotion-classification' },
  },
  {
    title: 'FootFit — Non-Contact Foot Dimension Measurement System',
    role: 'Team Project',
    year: '2026',
    description:
      'Computer vision system for measuring foot dimensions and classifying foot fit using an ID-1 card as reference.',
    banner: footfitBanner,
    detail: {
      overview:
        'FootFit is a computer vision system designed to estimate foot dimensions from a single photograph without requiring specialized hardware. By placing a standard ID-1 card such as a KTP, ATM, or credit card beside the foot, the system uses the card’s known dimensions to correct perspective, establish scale, measure the foot, and classify its proportions.',
      sections: [
        {
          type: 'approach',
          title: 'How It Works',
          items: [
            {
              number: '01',
              title: 'Reference Card Detection',
              text: 'The system detects the ID-1 card using contour area, extent, and aspect-ratio filtering to identify the reference object in the image.',
            },
            {
              number: '02',
              title: 'Perspective & Scale Correction',
              text: 'The four card corners are ordered and transformed using a homography. Its known 85.60 mm width provides the pixel-to-millimetre scale.',
            },
            {
              number: '03',
              title: 'Foot Segmentation',
              text: 'Gray-world white balancing and OpenCV GrabCut are used to separate the foot from the surrounding floor.',
            },
            {
              number: '04',
              title: 'Measurement',
              text: 'Foot length and width are converted from pixels to millimetres using the calculated pixels-per-millimetre scale.',
            },
            {
              number: '05',
              title: 'Fit Classification',
              text: 'The Foot Index, calculated as width divided by length, is used to classify the foot as Narrow-Fit, Normal-Fit, or Wide-Fit.',
            },
          ],
        },
        {
          type: 'specification',
          title: 'Reference Standard',
          text: 'FootFit uses the ISO/IEC 7810 ID-1 standard, shared by KTP, ATM, and credit cards, with a known physical size of 85.60 × 53.98 mm.',
        },
        {
          type: 'results',
          title: 'Fit Classification',
          metrics: [
            { value: '< 37.71%', label: 'Narrow-Fit' },
            { value: '37.71–42.17%', label: 'Normal-Fit' },
            { value: '≥ 42.17%', label: 'Wide-Fit' },
          ],
        },
        {
          type: 'implementation',
          title: 'Segmentation',
          text: 'No deep-learning framework is used. Segmentation uses GrabCut, an OpenCV graph-cut algorithm.',
        },
        {
          type: 'limitations',
          title: 'Limitations',
          items: [
            { text: 'Measurement accuracy has not yet been formally validated against physically measured feet.' },
            { text: 'Detection depends on the reference card being fully visible and sufficiently contrasted against the floor.' },
            { text: 'GrabCut segmentation can struggle when the foot and floor have similar colors.' },
            { text: 'The current system supports a single ID-1 reference card.' },
          ],
        },
      ],
    },
    technology: {
      groups: [
        { title: 'Computer Vision', items: ['OpenCV', 'GrabCut', 'Contour Detection', 'Homography'] },
        { title: 'Backend', items: ['Python', 'FastAPI', 'Uvicorn'] },
        { title: 'Infrastructure', items: ['Docker', 'Render'] },
      ],
    },
    links: {
      github: 'https://github.com/ValentinoAllen/FootFit',
      live: 'https://footfit.onrender.com/',
    },
  },
  {
    title: 'DevPath — Career Profile Segmentation System',
    role: 'Team Project',
    year: '2026',
    description:
      'Unsupervised ML system that segments developers into six career personas and generates personalized skill-gap insights.',
    banner: DevPathBanner,
    detail: {
      overview:
        'DevPath is a career profile segmentation system designed to help students and early-career developers understand which developer persona best matches their current skill set. Instead of relying on generic career recommendations, the system learns patterns from approximately 23,000 professional developer profiles and uses those patterns to generate a persona, skill gaps, and a learning roadmap.',
      sections: [
        {
          type: 'approach',
          title: 'Segmentation Pipeline',
          items: [
            {
              number: '01',
              title: 'Multi-hot Encoding',
              text: 'User skills are transformed into a 186-dimensional binary representation covering programming languages, frameworks, databases, platforms, environments, and AI technologies.',
            },
            {
              number: '02',
              title: 'UMAP Transformation',
              text: 'The high-dimensional skill representation is reduced to a 15-dimensional embedding using UMAP with Jaccard distance.',
            },
            {
              number: '03',
              title: 'K-Means Clustering',
              text: 'The transformed profiles are assigned to one of six developer personas using a trained K-Means model.',
            },
            {
              number: '04',
              title: 'Profile Analysis',
              text: 'The resulting cluster is used to generate a persona label, confidence score, trait coverage, skill gaps, and a learning roadmap.',
            },
          ],
        },
        {
          type: 'dataset',
          title: 'Dataset',
          text: 'The system is trained using the Stack Overflow Developer Survey 2025. Approximately 48,867 raw responses are reduced to around 23,387 profiles after cleaning.',
        },
        {
          type: 'features',
          title: 'Outputs',
          items: [
            { text: 'Developer persona classification' },
            { text: 'Confidence score based on cluster distances' },
            { text: 'Trait coverage across skill categories' },
            { text: 'Relevant skill gaps' },
            { text: 'Ranked learning roadmap' },
          ],
        },
      ],
    },
    technology: {
      groups: [
        { title: 'Machine Learning', items: ['UMAP', 'K-Means', 'Jaccard Distance'] },
        { title: 'Backend', items: ['Python', 'Flask'] },
        { title: 'Data', items: ['Stack Overflow Developer Survey 2025'] },
      ],
    },
    links: {
      github: 'https://github.com/SauHin/DevPath',
      live: 'http://trydevpath.vercel.app/',
    },
  },
  {
    title: 'TixConzer App',
    role: 'Team Project',
    year: '2025',
    description:
      'Java Swing ticket management application with interactive seating, multi-role access, simulated payments, and CSV persistence.',
    banner: TixConzerBanner,
    detail: {
      overview:
        'TixConzer is a desktop-based concert ticket management application developed in Java Swing. The system provides separate customer and administrator workflows, interactive seat selection, simulated payment methods, and file-based persistence using CSV data. The project focuses on applying object-oriented programming principles to a complete application workflow.',
      sections: [
        {
          type: 'features',
          title: 'Key Features',
          items: [
            {
              number: '01',
              title: 'Interactive Seat Map',
              text: 'A visual grid allows customers to browse and select available Regular and VIP seats, with different states represented visually.',
            },
            {
              number: '02',
              title: 'Multi-Role System',
              text: 'Customers can manage bookings, top up their balance, and view purchased tickets, while administrators can monitor the venue, cancel bookings, and reset data.',
            },
            {
              number: '03',
              title: 'Simulated Payment',
              text: 'The application supports Bank Transfer and Credit Card payment flows, including 16-digit card validation.',
            },
            {
              number: '04',
              title: 'CSV Persistence',
              text: 'User and venue data are automatically stored and retrieved using CSV files.',
            },
          ],
        },
        {
          type: 'architecture',
          title: 'Object-Oriented Design',
          items: [
            {
              title: 'Inheritance',
              text: 'Admin and Customer extend the User abstraction, while VipSeat and RegSeat extend the Seat abstraction.',
            },
            {
              title: 'Polymorphism',
              text: 'Different seat types implement pricing behavior differently, while payment methods provide separate implementations through a shared interface.',
            },
            {
              title: 'Encapsulation',
              text: 'Core object attributes are kept private and accessed through controlled methods such as getters, setters, and domain-specific operations.',
            },
            {
              title: 'Abstraction',
              text: 'Abstract User and Seat classes define shared behavior while preventing generic objects from being instantiated where specialized roles are required.',
            },
          ],
        },
      ],
    },
    technology: {
      groups: [
        { title: 'Language', items: ['Java'] },
        { title: 'GUI', items: ['Java Swing'] },
        { title: 'Persistence', items: ['CSV'] },
      ],
    },
    links: { github: 'https://github.com/SauHin/TixConzer' },
  },
  {
    title: 'Aether-Vision — On-Device Dashcam Risk Anticipation',
    role: 'Team Project',
    year: '2026',
    description:
      'Uncertainty-aware deep learning PWA for dashcam collision anticipation, achieving 0.318 Val AP and 0.0088 Test ECE.',
    banner: AetherVisionBanner,
    detail: {
      overview:
        'Aether-Vision is an uncertainty-aware traffic risk and collision anticipation system designed to warn drivers 1–3 seconds before a potential hazard using only a smartphone dashcam. Built on 1,500 real Nexar dashcam videos with a strict video-level anti-leakage protocol, the system combines pretrained visual and object perception with a causal Spatial-Object Motion-GRU ensemble trained from scratch, calibrated with Platt scaling and deployed as a 100% offline ONNX Runtime Web PWA.',
      sections: [
        {
          type: 'methodology',
          title: 'Architecture & Pipeline',
          items: [
            {
              number: '01',
              title: 'Dual-Stream Perception',
              text: 'Samples dashcam video at 4 FPS across a strictly causal 16-frame (4-second) rolling window, pairing frozen MobileNetV3-Small appearance embeddings (576-d) with deterministic YOLO11s spatial object-kinematics descriptors (40-d) across six road-actor classes.',
            },
            {
              number: '02',
              title: 'Spatial-Object Motion-GRU',
              text: 'A compact causal unidirectional GRU with attention pooling (~497K parameters × 3 seeds) trained from scratch processes per-step motion deltas, motion energy, window-relative deviations, and multi-scale summaries to model closing speed and cut-in risk.',
            },
            {
              number: '03',
              title: 'Calibration & Uncertainty Abstain',
              text: 'Platt scaling fitted via video-grouped validation CV keeps calibration error below 1%, 3-seed ensemble disagreement abstains when uncertain (-72.7% normal false positives), and Causal EMA (α = 0.50) prevents flickering alerts.',
            },
            {
              number: '04',
              title: 'On-Device Offline PWA',
              text: 'Exported to ONNX (max numerical diff 2.38e-6 vs PyTorch) with FP16 weight packing and multi-threaded WASM SIMD (COOP/COEP), running 100% locally in mobile and desktop browsers on Cloudflare Workers with Live Cam and Demo modes.',
            },
          ],
        },
        {
          type: 'dataset',
          title: 'Dataset & Protocol',
          text: 'Trained and evaluated on the Nexar Collision Prediction dataset containing 1,500 labeled dashcam videos (750 collision/near-miss, 750 normal), strictly split at the video level (70% train / 15% validation / 15% held-out test, seed 42) into 104,573 causal 4-second windows at 4 FPS (0.25s stride). Because only 4.6% of windows are hazardous, Average Precision (AP) is used as the primary metric instead of accuracy.',
        },
        {
          type: 'results',
          title: 'Results',
          metrics: [
            { value: '0.318', label: 'E4 Val AP (+87% vs Baseline)' },
            { value: '0.841', label: 'E4 Val ROC-AUC' },
            { value: '0.2618', label: 'E3 Held-Out Test AP (EMA 0.2644)' },
            { value: '0.0088', label: 'Held-Out Test ECE (4× Calibrated)' },
            { value: '-72.7%', label: 'Normal FP Reduction via Abstain' },
            { value: '1.33s', label: 'Held-Out High-Tier Lead Time' },
          ],
        },
        {
          type: 'insights',
          title: 'Experimental Progression & Key Findings',
          items: [
            {
              text: 'Validation performance climbed steadily across iterations: Baseline 50/50 GRU (0.170 AP, 0.751 ROC-AUC) → E1 Natural Prior (0.196 AP, 0.791 ROC-AUC) → E3 3-Seed HybridMotionGRU (0.272 AP, 0.814 ROC-AUC) → E4 Spatial-Object Motion-GRU (0.318 AP, 0.841 ROC-AUC).',
            },
            {
              text: 'In one-shot held-out evaluation on 221 unseen test videos (zero retuning), E3 outperformed the Baseline by +0.0757 AP (95% paired video-cluster bootstrap CI [+0.0107, +0.1283]), while locked Platt scaling reduced ECE 4× (0.0351 → 0.0088).',
            },
            {
              text: 'The 3-seed Deep Ensemble ran 11.9× faster than 30-pass MC Dropout (16.39 ms vs 191.14 ms per window) with higher Val AP (0.2720 vs 0.2677); selective abstain retained 91.5% coverage while cutting classification error by 42.0% and normal false positives by 72.7%.',
            },
            {
              text: 'Causal EMA (α = 0.50) cut false alert episodes by 42.9% (91 → 52) and kept 77% of normal test videos completely silent while maintaining a 1.33-second average warning lead time.',
            },
          ],
        },
        {
          type: 'limitations',
          title: 'Limitations',
          items: [
            { text: 'Assistive preview only, not a production-grade ADAS safety system; drivers must always keep full attention on the road.' },
            { text: 'A single forward-facing camera without steering-angle or side-radar sensors cannot reliably distinguish side blind-spot turning collisions from normal oncoming traffic.' },
            { text: 'Extreme lighting conditions such as dark night roads or heavy windshield glare reduce visual detail and make early risk scoring more challenging.' },
            { text: 'Because hazardous windows represent only ~4.6% of driving footage, alert thresholds require balancing early recall against false-alarm rates in dense urban traffic.' },
          ],
        },
      ],
    },
    technology: {
      groups: [
        { title: 'Deep Learning', items: ['PyTorch', 'MobileNetV3-Small', 'YOLO11s', 'Causal Motion-GRU'] },
        { title: 'Calibration & Uncertainty', items: ['3-Seed Deep Ensemble', 'Platt Scaling', 'Epistemic Abstain', 'Causal EMA'] },
        { title: 'On-Device Deployment', items: ['ONNX Runtime Web', 'WASM SIMD', 'PWA', 'Cloudflare Workers'] },
      ],
    },
    links: {
      github: 'https://github.com/ShaneAnthonyy/Aether-Vision',
      live: 'https://aether-vision.shvne.workers.dev/',
    },
  },
]

export const certificates = [
  {
    title: 'Microsoft AI-900T00-A: Belajar AI dari Dasar',
    issuer: 'Microsoft Elevate AI Training Session — Pelatihan Azure AI Fundamentals',
    detail: '15 hours of learning · Demonstration of learning',
    date: 'Mar 29, 2026',
    url: 'https://drive.google.com/file/d/1eHgFE3CGTGBndlx5mKH-elODxMNJlwUA/view?usp=sharing',
  },
]

export const contact = {
  github: 'https://github.com/ShaneAnthonyy',
  githubLabel: 'github.com/ShaneAnthonyy',
  email: 'shaneanthony736@gmail.com',
  linkedin: 'https://www.linkedin.com/in/shane-anthony26/',
  linkedinLabel: 'linkedin.com/in/shane-anthony26',
  location: 'Tangerang, Indonesia',
  availability: 'Available for Software Developer Internship',
  responseTime: 'Open to interviews & collaboration',
}

export const portfolioSectionIds = ['home', 'about', 'skills', 'projects', 'certificates', 'contact']
