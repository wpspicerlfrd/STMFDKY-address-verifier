/* =========================================================
   MODULAR PROTOCOL TRAINING NOTICE (REMOVE AFTER ROLLOUT)
   Set `enabled: false` or delete this block once rolled out.
   ========================================================= */
const protocolNotice = (() => {
    const config = {
        enabled: true, // <-- Set to false when agency-wide rollout is complete
        requireAckEachOpen: true, // true = pops up every time Protocols tab is selected
        storageKey: 'stmfd_protocol_training_ack_v1',
        title: 'Protocol Training & Effective Status Notice',
        message:
            'These protocols are NOT in effect for you until you have completed required training on them. By continuing, you acknowledge that you have received proper training on any protocol you apply.',
        ackLabel: 'I Acknowledge & Continue',
        cancelLabel: 'Return to Previous Tab'
    };

    let overlayEl = null;
    let previousTab = 'verifier';
    let resolver = null;

    function injectStyles() {
        if (document.getElementById('protocol-notice-styles')) return;
        const style = document.createElement('style');
        style.id = 'protocol-notice-styles';
        style.textContent = `
            .proto-notice-backdrop {
                position: fixed;
                inset: 0;
                background: rgba(15, 23, 42, 0.65);
                display: none;
                align-items: center;
                justify-content: center;
                padding: 14px;
                z-index: 9999;
            }
            .proto-notice-backdrop.is-open {
                display: flex;
            }
            .proto-notice-modal {
                background: #ffffff;
                max-width: 460px;
                width: 100%;
                border-radius: 12px;
                border-top: 5px solid #d69e2e;
                box-shadow: 0 12px 30px rgba(0, 0, 0, 0.25);
                padding: 18px;
                box-sizing: border-box;
                color: #2d3748;
            }
            .proto-notice-badge {
                display: inline-block;
                background: #fef3c7;
                color: #78350f;
                border: 1px solid #d97706;
                font-size: 11px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.4px;
                padding: 3px 8px;
                border-radius: 999px;
                margin-bottom: 8px;
            }
            .proto-notice-title {
                margin: 0 0 8px;
                font-size: 17px;
                font-weight: 800;
                color: #003366;
            }
            .proto-notice-text {
                margin: 0 0 16px;
                font-size: 13.5px;
                line-height: 1.5;
                color: #2d3748;
            }
            .proto-notice-actions {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .proto-notice-ack-btn {
                background: #003366;
                color: #ffffff;
                border: none;
                border-radius: 6px;
                padding: 11px 14px;
                min-height: 44px;
                font-size: 14px;
                font-weight: 700;
                cursor: pointer;
                width: 100%;
            }
            .proto-notice-ack-btn:hover {
                background: #002244;
            }
            .proto-notice-cancel-btn {
                background: #edf2f7;
                color: #4a5568;
                border: 1px solid #cbd5e0;
                border-radius: 6px;
                padding: 10px 14px;
                min-height: 42px;
                font-size: 13px;
                font-weight: 700;
                cursor: pointer;
                width: 100%;
            }
            .proto-notice-cancel-btn:hover {
                background: #e2e8f0;
            }
        `;
        document.head.appendChild(style);
    }

    function ensureModal() {
        if (overlayEl) return overlayEl;
        injectStyles();

        overlayEl = document.createElement('div');
        overlayEl.id = 'protocolTrainingNoticeModal';
        overlayEl.className = 'proto-notice-backdrop';
        overlayEl.setAttribute('role', 'dialog');
        overlayEl.setAttribute('aria-modal', 'true');
        overlayEl.setAttribute('aria-labelledby', 'protoNoticeTitle');

        overlayEl.innerHTML = `
            <div class="proto-notice-modal">
                <span class="proto-notice-badge">Training Acknowledgment Required</span>
                <h3 id="protoNoticeTitle" class="proto-notice-title">${config.title}</h3>
                <p class="proto-notice-text">${config.message}</p>
                <div class="proto-notice-actions">
                    <button type="button" id="protoNoticeAckBtn" class="proto-notice-ack-btn">
                        ${config.ackLabel}
                    </button>
                    <button type="button" id="protoNoticeCancelBtn" class="proto-notice-cancel-btn">
                        ${config.cancelLabel}
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(overlayEl);

        overlayEl.querySelector('#protoNoticeAckBtn').addEventListener('click', () => {
            if (!config.requireAckEachOpen) {
                try {
                    sessionStorage.setItem(config.storageKey, 'true');
                } catch (_) {}
            }
            closeModal(true);
        });

        overlayEl.querySelector('#protoNoticeCancelBtn').addEventListener('click', () => {
            closeModal(false);
        });

        return overlayEl;
    }

    function closeModal(acknowledged) {
        if (overlayEl) {
            overlayEl.classList.remove('is-open');
        }
        if (typeof resolver === 'function') {
            const done = resolver;
            resolver = null;
            done(acknowledged);
        }
    }

    function shouldShow() {
        if (!config.enabled) return false;
        if (config.requireAckEachOpen) return true;
        try {
            return sessionStorage.getItem(config.storageKey) !== 'true';
        } catch (_) {
            return true;
        }
    }

    function prompt(prevTabId) {
        previousTab = prevTabId || 'verifier';
        if (!shouldShow()) return Promise.resolve(true);

        const modal = ensureModal();
        modal.classList.add('is-open');

        return new Promise((resolve) => {
            resolver = resolve;
            setTimeout(() => {
                const btn = document.getElementById('protoNoticeAckBtn');
                if (btn) btn.focus();
            }, 20);
        });
    }

    function getFallbackTab() {
        return previousTab;
    }

    return {
        prompt,
        getFallbackTab,
        isEnabled: () => Boolean(config.enabled)
    };
})();
