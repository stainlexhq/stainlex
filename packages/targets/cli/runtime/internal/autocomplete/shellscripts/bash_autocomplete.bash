# Completes {{binary}} in bash. Load it with: source <({{binary}} @completion bash)

__{{binary}}_complete() {
	local line=${COMP_LINE:0:COMP_POINT} rest word current typed directive name description index
	local -a words
	COMPREPLY=()

	# Bash also splits at ":" and "=", which commands and flags contain: parts with no space between them are one word.
	words=("")
	for ((index = 0; index <= COMP_CWORD; index++)); do
		word=${COMP_WORDS[index]}
		rest=${line#"${line%%[![:space:]]*}"}
		if ((index == COMP_CWORD)); then
			word=$rest
		fi
		if [[ $rest != "$line" ]]; then
			words+=("")
		fi
		words[${#words[@]}-1]+=$word
		line=${rest#"$word"}
	done
	current=${words[${#words[@]}-1]}

	# Bash replaces only what follows the last ":" or "=", so the text before it is left out of each name.
	typed=$current
	while [[ $typed && ($typed != *[:=] || $COMP_WORDBREAKS != *"${typed: -1}"*) ]]; do
		typed=${typed%?}
	done

	{
		IFS= read -r directive
		while IFS=$'\t' read -r name description; do
			COMPREPLY+=("${name#"$typed"}")
		done
	} < <(command {{binary}} __complete "${words[@]:1}" 2>/dev/null)

	if [[ $directive != files ]]; then
		# Older versions of bash have no compopt, and then offer files when there is no name to offer.
		compopt +o default 2>/dev/null
	fi
	return 0
}

complete -o default -F __{{binary}}_complete {{binary}}
