/**
 * AnatomeX Interactive 3D Quiz Engine
 * Rule 31: "Find this part on the body", with score, timer, and review of mistakes.
 */

export class QuizController {
    constructor(viewer, api, onStateChange) {
        this.viewer = viewer;
        this.api = api;
        this.onStateChange = onStateChange || (() => {});

        this.active = false;
        this.finished = false;
        this.systemFilter = 'visible';
        this.questions = [];
        this.currentIndex = 0;
        this.correctCount = 0;
        this.mistakes = [];
        this.elapsedSeconds = 0;
        this.lastFeedback = null;
        this._timerInterval = null;
    }

    async start({ systemFilter = 'visible', questionCount = 5 } = {}) {
        this.stop(false);
        this.systemFilter = systemFilter;

        if (systemFilter !== 'visible') {
            await this.viewer.setSystemVisibility(systemFilter, true);
        }

        // Gather eligible visible non-X-ray structures with reasonable clickable size
        const pool = [];
        for (const entry of this.viewer.meshRegistry.values()) {
            if (!entry.systemVisible || entry.isXRay) continue;
            if (systemFilter !== 'visible' && entry.systemSlug !== systemFilter) continue;
            if (entry.worldRadius < 0.012) continue;
            pool.push(entry);
        }

        if (pool.length < 3) {
            throw new Error('Enable at least one anatomical system with visible structures to start a quiz.');
        }

        // Shuffle deterministically with Fisher-Yates and deduplicate base names
        const shuffled = [...pool];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }

        const picked = [];
        const usedNames = new Set();
        for (const item of shuffled) {
            if (usedNames.has(item.displayName)) continue;
            usedNames.add(item.displayName);
            picked.push({
                meshKey: item.meshKey,
                displayName: item.displayName,
                baseName: item.displayName.replace(/\s+\((Left|Right)\)$/i, '').toLowerCase(),
                hasSide: /\((Left|Right)\)$/i.test(item.displayName),
                systemSlug: item.systemSlug
            });
            if (picked.length >= questionCount) break;
        }

        this.questions = picked;
        this.currentIndex = 0;
        this.correctCount = 0;
        this.mistakes = [];
        this.elapsedSeconds = 0;
        this.active = true;
        this.finished = false;
        this.lastFeedback = null;

        this.viewer.clearSelection(false);
        this.viewer.quizActive = true;
        this.viewer.onQuizPick = (clickedEntry) => this.handlePick(clickedEntry);

        this._timerInterval = setInterval(() => {
            this.elapsedSeconds++;
            this._emit();
        }, 1000);

        this._emit();
    }

    handlePick(clickedEntry) {
        if (!this.active || this.finished) return;
        const q = this.questions[this.currentIndex];
        if (!q) return;

        const exactMatch = clickedEntry.meshKey === q.meshKey || clickedEntry.displayName === q.displayName;
        if (exactMatch) {
            this.correctCount++;
            this.viewer.flashQuizFeedback(clickedEntry.meshKey, true);
            this.lastFeedback = {
                correct: true,
                message: `Correct: ${q.displayName}`
            };
        } else {
            this.mistakes.push({
                target_key: q.meshKey,
                target_name: q.displayName,
                clicked_name: clickedEntry.displayName
            });
            this.viewer.flashQuizFeedback(clickedEntry.meshKey, false);
            // Briefly highlight and frame the correct part so the learner sees where it actually is
            const trueEntry = this.viewer.meshRegistry.get(q.meshKey);
            if (trueEntry) {
                this.viewer.flashQuizFeedback(q.meshKey, true);
                this.viewer.flyToEntry(trueEntry);
            }
            this.lastFeedback = {
                correct: false,
                message: `You clicked ${clickedEntry.displayName}. Highlighted target: ${q.displayName}.`
            };
        }

        this._advanceOrFinish();
    }

    skipCurrent() {
        if (!this.active || this.finished) return;
        const q = this.questions[this.currentIndex];
        if (!q) return;
        this.mistakes.push({
            target_key: q.meshKey,
            target_name: q.displayName,
            clicked_name: 'Skipped'
        });
        const trueEntry = this.viewer.meshRegistry.get(q.meshKey);
        if (trueEntry) {
            this.viewer.flashQuizFeedback(q.meshKey, true);
            this.viewer.flyToEntry(trueEntry);
        }
        this.lastFeedback = {
            correct: false,
            message: `Skipped. Target was ${q.displayName}.`
        };
        this._advanceOrFinish();
    }

    async _advanceOrFinish() {
        if (this.currentIndex + 1 < this.questions.length) {
            this.currentIndex++;
            this._emit();
        } else {
            this._clearTimer();
            this.finished = true;
            this.viewer.quizActive = false;
            this.viewer.onQuizPick = null;
            this._emit();

            // Section B Rule 8: Save quiz attempt only when signed in
            if (this.api.user) {
                try {
                    await this.api.saveQuizAttempt({
                        system_filter: this.systemFilter,
                        total_questions: this.questions.length,
                        correct_answers: this.correctCount,
                        duration_seconds: this.elapsedSeconds,
                        mistakes: this.mistakes
                    });
                } catch (_) {
                    // Keep quiz results visible even when offline
                }
            }
        }
    }

    stop(notify = true) {
        this._clearTimer();
        this.active = false;
        this.finished = false;
        this.viewer.quizActive = false;
        this.viewer.onQuizPick = null;
        if (notify) this._emit();
    }

    _clearTimer() {
        if (this._timerInterval) {
            clearInterval(this._timerInterval);
            this._timerInterval = null;
        }
    }

    _emit() {
        this.onStateChange({
            active: this.active,
            finished: this.finished,
            total: this.questions.length,
            currentIndex: this.currentIndex,
            currentQuestion: this.questions[this.currentIndex] || null,
            correctCount: this.correctCount,
            elapsedSeconds: this.elapsedSeconds,
            mistakes: this.mistakes,
            lastFeedback: this.lastFeedback
        });
    }
}
