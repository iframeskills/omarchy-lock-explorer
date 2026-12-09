test:
	@if command -v jsv-file-length >/dev/null 2>&1; then \
		jsv-file-length run "$(CURDIR)" --strict || echo "warning: file-length check reported a problem"; \
	else \
		echo "warning: jsv-file-length is unavailable"; \
	fi
	node --test tests/*.test.cjs
	python3 tests/qml-syntax-report.test.py
	python3 tests/safe-paths.test.py
	bash extras/test-safe-paths.sh
	bash extras/test-root-theme.sh
	bash extras/test-layout-values.sh
	bash extras/test-bar-icon.sh

mutation:
	python3 extras/mutation-test.py run

.PHONY: test mutation
