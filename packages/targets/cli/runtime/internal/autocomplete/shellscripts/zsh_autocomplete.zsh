#compdef {{binary}}
# Completes {{binary}} in zsh. Load it with: source <({{binary}} @completion zsh)
# or save it as _{{binary}} in a directory of $fpath.

_{{binary}}() {
	local line name description
	local -a answer names displays
	answer=("${(@f)$(command {{binary}} __complete "${(@Q)words[2,CURRENT-1]}" "${(Q)PREFIX}" 2>/dev/null)}")

	if [[ ${answer[1]} == files ]]; then
		if [[ $PREFIX == --*=* ]]; then
			compset -P 1 '*='
		fi
		compset -P '(@file://|@data://|@)'
		_files
		return
	fi

	for line in "${(@)answer[2,-1]}"; do
		name=${line%%$'\t'*}
		description=${line#*$'\t'}
		names+=("$name")
		displays+=("$name${description:+  -- $description}")
	done
	(( ${#names} )) && compadd -l -d displays -a names
}

if [[ ${funcstack[1]} == _{{binary}} ]]; then
	_{{binary}} "$@"
else
	compdef _{{binary}} {{binary}}
fi
