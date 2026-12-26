# Completes {{binary}} in fish. Load it with: {{binary}} @completion fish | source

function __{{binary}}_complete
    set -l words (commandline -opc)
    set -e words[1]
    set -l current (commandline -ct)
    set -l answer (command {{binary}} __complete $words "$current" 2>/dev/null)
    set -l directive "$answer[1]"
    set -e answer[1]

    if test "$directive" = files
        # Only the path is completed, after the flag's name and the @.
        set -l prefix (string match -r -- '^(?:--[^=]*=)?(?:@file://|@data://|@)?' "$current")
        set -l path (string sub -s (math (string length -- "$prefix") + 1) -- "$current")
        for found in (__fish_complete_path "$path")
            printf '%s\n' "$prefix$found"
        end
        return
    end

    for line in $answer
        printf '%s\n' "$line"
    end
end

complete -c {{binary}} -f -k -a '(__{{binary}}_complete)'
