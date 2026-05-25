const { execSync } = require('child_process');

try {
	const stagedDiff = execSync('git diff --cached', { encoding: 'utf8' });
	console.log('=== STAGED DIFF ===\n' + (stagedDiff || '(no staged changes)'));

	const status = execSync('git status --porcelain', { encoding: 'utf8' });
	console.log('=== STATUS ===\n' + (status || '(clean)'));
} catch (err) {
	console.error('git command failed:', err.message);
	if (err.stderr) console.error(err.stderr.toString());
	process.exit(1);
}

console.log('pre-commit script finished');