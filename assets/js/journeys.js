/**
 * AnatomeX Guided Anatomical Camera Journeys
 * Rule 30: Guided camera tours for blood flow, food digestion, and breathing,
 * with play, pause, previous step, and next step controls.
 */

export const JOURNEYS = {
    blood_flow: {
        id: 'blood_flow',
        title: 'Blood Flow Tour',
        subtitle: 'Systemic venous return, pulmonary oxygenation, and arterial distribution',
        systems: ['cardiovascular', 'respiratory', 'skeleton'],
        xraySystems: ['skeleton', 'respiratory'],
        steps: [
            {
                title: '1. Venous Return (Venae Cavae)',
                targets: ['Superior_vena_cava', 'Inferior_vena_cava', 'Right_brachiocephalic_vein'],
                description: 'Deoxygenated blood returning from the head, arms, trunk, and lower body enters the heart through the superior and inferior venae cavae.'
            },
            {
                title: '2. Right Heart & Tricuspid Valve',
                targets: ['Right_atrium', 'Septal_leaflet_of_right_atrioventricular_valve', 'Inferior_leaflet_of_right_atrioventricular_valve', 'Heart'],
                description: 'Blood fills the right atrium and passes through the right atrioventricular (tricuspid) valve into the muscular right ventricle.'
            },
            {
                title: '3. Pulmonary Trunk to Lungs',
                targets: ['Bifurcation_of_pulmonary_trunk', 'Pulmonary_trunk', 'Anterior_semilunar_leaflet_of_pulmonary_valve'],
                description: 'The right ventricle pumps blood across the pulmonary valve into the pulmonary trunk, which splits toward the left and right lungs.'
            },
            {
                title: '4. Alveolar Gas Exchange',
                targets: ['Superior_lobe_of_right_lung', 'Superior_lobe_of_left_lung'],
                description: 'Across pulmonary capillary beds in the lungs, carbon dioxide is released for exhalation and fresh oxygen binds to hemoglobin.'
            },
            {
                title: '5. Left Heart & Mitral Valve',
                targets: ['Posterior_leaflet_of_left_atrioventricular_valve', 'Anterior_leaflet_of_left_atrioventricular_valve', 'Left_coronary_leaflet'],
                description: 'Oxygen-rich blood returns via pulmonary veins into the left atrium, crosses the mitral valve, and enters the thick-walled left ventricle.'
            },
            {
                title: '6. Aortic Arch & Systemic Arteries',
                targets: ['Arch_of_aorta', 'Ascending_aorta', 'Thoracic_aorta', 'Abdominal_aorta'],
                description: 'The left ventricle ejects oxygenated blood through the aortic valve into the aorta, supplying the brain, organs, and limbs.'
            }
        ]
    },
    digestion: {
        id: 'digestion',
        title: 'Food Digestion Tour',
        subtitle: 'Ingestion, enzymatic breakdown, nutrient absorption, and transit',
        systems: ['digestive', 'skeleton'],
        xraySystems: ['skeleton'],
        steps: [
            {
                title: '1. Oral Cavity & Salivary Glands',
                targets: ['Parotid_gland__R', 'Submandibular_gland__R', 'Uvula_of_palate', 'Tongue'],
                description: 'Mastication mechanically breaks down food while parotid, submandibular, and sublingual glands secrete amylase-rich saliva.'
            },
            {
                title: '2. Pharynx & Esophagus',
                targets: ['Oesophagus', 'Esophagus', 'Pharynx'],
                description: 'Coordinated peristaltic muscle waves propel the swallowed bolus down the esophagus behind the trachea and through the diaphragm.'
            },
            {
                title: '3. Stomach',
                targets: ['Stomach', 'Body_of_stomach', 'Fundus_of_stomach'],
                description: 'Gastric acid and pepsin digest proteins while rhythmic muscular contractions churn food into semi-liquid chyme.'
            },
            {
                title: '4. Liver, Gallbladder & Pancreas',
                targets: ['Liver', 'Gallbladder', 'Pancreas'],
                description: 'The liver produces bile (stored in the gallbladder) to emulsify fats, while pancreatic enzymes neutralize acid and digest nutrients.'
            },
            {
                title: '5. Small Intestine (Duodenum to Ileum)',
                targets: ['Duodenum', 'Jejunum', 'Ileum', 'Small_intestine'],
                description: 'Chemical digestion finishes in the duodenum, and nutrients absorb across the folded mucosal villi of the jejunum and ileum.'
            },
            {
                title: '6. Large Intestine (Colon)',
                targets: ['Ascending_colon', 'Transverse_colon', 'Descending_colon', 'Sigmoid_colon', 'Cecum'],
                description: 'The colon reabsorbs water and electrolytes, hosts beneficial gut microbiota, and compacts remaining waste for elimination.'
            }
        ]
    },
    breathing: {
        id: 'breathing',
        title: 'Breathing Tour',
        subtitle: 'Upper airway filtration, bronchial conduction, and thoracic mechanics',
        systems: ['respiratory', 'skeleton', 'muscles'],
        xraySystems: ['skeleton', 'muscles'],
        steps: [
            {
                title: '1. Nasal Passage & Upper Airway',
                targets: ['Inferior_nasal_concha_bone__R', 'Ethmoid_bone', 'Thyroid_cartilage'],
                description: 'Inspired air is warmed, humidified, and filtered across the nasal conchae before passing through the pharynx.'
            },
            {
                title: '2. Larynx (Voice Box)',
                targets: ['Thyroid_cartilage', 'Cricoid_cartilage', 'Arytenoid_cartilage__R'],
                description: 'Cartilaginous laryngeal structures guard the lower airway during swallowing and house the vocal folds.'
            },
            {
                title: '3. Trachea (Windpipe)',
                targets: ['Trachea'],
                description: 'C-shaped hyaline cartilage rings hold the trachea open in front of the esophagus as air descends into the chest.'
            },
            {
                title: '4. Bronchial Tree',
                targets: ['Right_main_bronchus', 'Left_main_bronchus', 'Right_inferior_lobar_bronchus', 'Superior_segmental_bronchus_of_right_lung_BVI'],
                description: 'At the carina, the airway divides into right and left main bronchi and branches into lobar and segmental bronchi.'
            },
            {
                title: '5. Pulmonary Lobes & Pleura',
                targets: ['Superior_lobe_of_right_lung', 'Middle_lobe_of_right_lung', 'Inferior_lobe_of_left_lung', 'Pleura'],
                description: 'The right lung has three lobes and the left lung has two lobes, enclosed in double-layered pleural membranes that reduce friction.'
            },
            {
                title: '6. Diaphragm & Ribcage Mechanics',
                targets: ['Diaphragm', 'Seventh_rib__R', 'Body_of_sternum'],
                description: 'During inhalation, the dome-shaped diaphragm contracts downward and ribs elevate, lowering intrathoracic pressure to draw air in.'
            }
        ]
    }
};

export class JourneyController {
    constructor(viewer, onStateChange) {
        this.viewer = viewer;
        this.onStateChange = onStateChange || (() => {});
        this.activeJourney = null;
        this.stepIndex = 0;
        this.isPlaying = false;
        this._timer = null;
        this.stepDurationMs = 5200;
    }

    async start(journeyId) {
        const journey = JOURNEYS[journeyId];
        if (!journey) return;

        this.stop(false);
        this.activeJourney = journey;
        this.stepIndex = 0;
        this.isPlaying = true;
        this._emit();

        // Ensure needed systems are loaded and overlying outer structures are X-rayed so organs are clear
        for (const slug of journey.systems) {
            await this.viewer.setSystemVisibility(slug, true);
            const st = this.viewer.systemStates.get(slug);
            const shouldXRay = journey.xraySystems.includes(slug);
            if (st && st.xray !== shouldXRay) {
                await this.viewer.toggleSystemXRay(slug);
            }
        }

        await this.goToStep(0);
        this._scheduleNext();
    }

    async goToStep(index) {
        if (!this.activeJourney) return;
        const total = this.activeJourney.steps.length;
        this.stepIndex = ((index % total) + total) % total;
        const step = this.activeJourney.steps[this.stepIndex];

        // Resolve first matching target mesh currently available in registry
        let matchedKey = null;
        for (const cand of step.targets) {
            const cLower = cand.toLowerCase().replace(/_/g, ' ');
            for (const entry of this.viewer.meshRegistry.values()) {
                const mkLower = entry.meshKey.toLowerCase().replace(/_/g, ' ');
                const dnLower = entry.displayName.toLowerCase();
                if (mkLower === cand.toLowerCase() || mkLower.includes(cLower) || dnLower.includes(cLower)) {
                    matchedKey = entry.meshKey;
                    break;
                }
            }
            if (matchedKey) break;
        }

        if (matchedKey) {
            // Temporarily ensure target mesh system isn't X-rayed if it is the primary focus
            const entry = this.viewer.meshRegistry.get(matchedKey);
            if (entry && entry.systemSlug !== 'skeleton') {
                const st = this.viewer.systemStates.get(entry.systemSlug);
                if (st && st.xray) {
                    await this.viewer.toggleSystemXRay(entry.systemSlug);
                }
            }
            await this.viewer.selectStructure(matchedKey, { fly: true, notify: true });
        }

        this._emit();
    }

    togglePlayPause() {
        if (!this.activeJourney) return;
        this.isPlaying = !this.isPlaying;
        if (this.isPlaying) {
            this._scheduleNext();
        } else {
            this._clearTimer();
        }
        this._emit();
    }

    async nextStep() {
        if (!this.activeJourney) return;
        this._clearTimer();
        await this.goToStep(this.stepIndex + 1);
        if (this.isPlaying) this._scheduleNext();
    }

    async prevStep() {
        if (!this.activeJourney) return;
        this._clearTimer();
        await this.goToStep(this.stepIndex - 1);
        if (this.isPlaying) this._scheduleNext();
    }

    stop(notify = true) {
        this._clearTimer();
        this.activeJourney = null;
        this.isPlaying = false;
        this.stepIndex = 0;
        if (notify) this._emit();
    }

    _scheduleNext() {
        this._clearTimer();
        if (!this.isPlaying || !this.activeJourney) return;
        this._timer = setTimeout(async () => {
            if (!this.isPlaying || !this.activeJourney) return;
            if (this.stepIndex + 1 < this.activeJourney.steps.length) {
                await this.goToStep(this.stepIndex + 1);
                this._scheduleNext();
            } else {
                this.isPlaying = false;
                this._emit();
            }
        }, this.stepDurationMs);
    }

    _clearTimer() {
        if (this._timer) {
            clearTimeout(this._timer);
            this._timer = null;
        }
    }

    _emit() {
        this.onStateChange({
            active: Boolean(this.activeJourney),
            journey: this.activeJourney,
            stepIndex: this.stepIndex,
            step: this.activeJourney ? this.activeJourney.steps[this.stepIndex] : null,
            isPlaying: this.isPlaying
        });
    }
}
